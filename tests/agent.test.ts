/**
 * Agent loop tests with a scripted model: no network, no API key.
 * They prove the guarantees hold whatever the model says.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseArgs, runReplyMerge, runReview } from "@/core/agent/run";
import { toGeminiSchema, type Content, type GenerateRequest, type GenerateResult, type LlmClient } from "@/core/agent/llm";
import type { Skeptic } from "@/core/agent/skeptic";
import type { AgentEvent } from "@/core/schemas";
import { BAKERY } from "./fixtures";

type Call = { name: string; args?: Record<string, unknown> };

/** Each script step is the model's next turn: tool calls, or plain text. */
function scripted(steps: (Call[] | string)[]): LlmClient & { requests: GenerateRequest[] } {
  const requests: GenerateRequest[] = [];
  let i = 0;
  return {
    requests,
    async generate(req): Promise<GenerateResult> {
      requests.push(structuredClone(req));
      const step = steps[Math.min(i++, steps.length - 1)]!;
      const content: Content =
        typeof step === "string"
          ? { role: "model", parts: [{ text: step }] }
          : { role: "model", parts: step.map((c) => ({ functionCall: { name: c.name, args: c.args ?? {} } })) };
      return { content, finishReason: "STOP", usage: { input: 100, cached: 0, output: 20 } };
    },
  };
}

const skepticFlagsLaunch: Skeptic = async (items) =>
  items.map((i) => ({ id: i.id, verdict: /launch event/i.test(i.quote) ? ("inferred" as const) : ("stated" as const), reason: "test" }));

function run(client: LlmClient, skeptic: Skeptic = skepticFlagsLaunch, limits = {}) {
  const events: AgentEvent[] = [];
  return runReview(BAKERY, "website", { client, skeptic, emit: (e) => events.push(e), signal: new AbortController().signal, limits }).then((r) => ({ ...r, events }));
}

const point = (decision_id: string, status: "confirmed" | "unclear", claim: string, quote: string, reason: string | null = null): Call => ({
  name: "record_point",
  args: { decision_id, status, claim, quote, reason, second_quote: null, replace_id: null },
});

describe("agent loop (scripted model)", () => {
  it("rejects an invented quote and accepts the corrected one", async () => {
    const r = await run(
      scripted([
        [{ name: "load_catalogue", args: { project_type: "website" } }],
        [point("features", "confirmed", "Page: menu page", "It needs a menu page with prices")],
        [point("features", "confirmed", "Page: menu page", "It needs a menu page")],
        "done",
      ]),
      undefined,
      { maxRounds: 4 },
    );
    const results = r.events.filter((e) => e.type === "tool_result" && e.name === "record_point");
    expect(results.map((e) => (e as { verdict: string }).verdict)).toEqual(["rejected", "accepted"]);
    expect(r.ctx.stats.quotesRejected).toBe(1);
    expect(r.ctx.stats.quotesFixed).toBe(1);
    // Every stored point's quote is an exact span of the request (G1).
    for (const p of r.ctx.points.values()) for (const s of p.spans) expect(BAKERY.slice(s.start, s.end)).toBe(p.quote!.slice(0, s.end - s.start));
  });

  it("an event date is never a Confirmed deadline, even if the skeptic misses it", async () => {
    const lenient: Skeptic = async (items) => items.map((i) => ({ id: i.id, verdict: "stated" as const, reason: "test" }));
    for (const quote of ["Our launch event is on 15 January", "15 January"]) {
      const r = await run(
        scripted([[{ name: "load_catalogue", args: { project_type: "website" } }], [point("deadline", "confirmed", "Launch event: 15 January", quote)], [{ name: "challenge_points" }], "stop"]),
        lenient,
        { maxRounds: 4 },
      );
      const deadlines = [...r.ctx.points.values()].filter((x) => x.decisionId === "deadline");
      expect(deadlines.some((p) => p.quote === quote && p.status === "unclear" && p.reason === "IMPLIED")).toBe(true);
      expect(deadlines.every((p) => p.status !== "confirmed")).toBe(true);
    }
  });

  it("a point the skeptic finds inferred is demoted and cannot be re-confirmed", async () => {
    const r = await run(
      scripted([
        [{ name: "load_catalogue", args: { project_type: "website" } }],
        [point("goal", "confirmed", "Goal: the launch event", "Our launch event is on 15 January")],
        [{ name: "challenge_points" }],
        [point("goal", "confirmed", "Goal: the launch event", "Our launch event is on 15 January")],
        "stop",
      ]),
      undefined,
      { maxRounds: 5 },
    );
    const p = [...r.ctx.points.values()].find((x) => x.decisionId === "goal")!;
    expect(p.status).toBe("unclear");
    expect(p.reason).toBe("IMPLIED");
    const last = r.events.filter((e) => e.type === "tool_result" && e.name === "record_point").at(-1) as { verdict: string };
    expect(last.verdict).toBe("rejected");
  });

  it("fails closed when the skeptic is down: confirmed points become Unclear", async () => {
    const down: Skeptic = async () => {
      throw new Error("offline");
    };
    const r = await run(
      scripted([
        [{ name: "load_catalogue", args: { project_type: "website" } }],
        [point("features", "confirmed", "Page: menu page", "It needs a menu page")],
        [{ name: "challenge_points" }],
        [{ name: "challenge_points" }],
        "stop",
      ]),
      down,
      { maxRounds: 5 },
    );
    expect([...r.ctx.points.values()].filter((p) => p.origin === "agent" && p.status === "confirmed")).toHaveLength(0);
  });

  it("stops at the round cap and Safe Mode fills the gaps", async () => {
    const r = await run(scripted([[{ name: "load_catalogue", args: { project_type: "website" } }], [{ name: "check_coverage", args: { no_requirement: [] } }]]), undefined, { maxRounds: 3 });
    expect(r.finished).toBe(false);
    expect(r.limit).toBe("rounds");
    expect(r.filledByRules).toBe(true);
    const done = r.events.find((e) => e.type === "done") as { finished: boolean; limit: string };
    expect(done).toMatchObject({ finished: false, limit: "rounds" });
  });

  it("finish_review refuses to end the run while checks are open", async () => {
    const r = await run(scripted([[{ name: "load_catalogue", args: { project_type: "website" } }], [{ name: "finish_review" }], "stop"]), undefined, { maxRounds: 3 });
    const fin = r.events.find((e) => e.type === "tool_result" && e.name === "finish_review") as { verdict: string };
    expect(fin.verdict).toBe("open");
    expect(r.finished).toBe(false);
  });

  it("returns tool errors to the model instead of crashing on bad arguments", async () => {
    const client = scripted([[{ name: "load_catalogue", args: { project_type: "spaceship" } }], [{ name: "no_such_tool" }], "stop"]);
    const r = await run(client, undefined, { maxRounds: 3 });
    const replies = client.requests[1]!.contents.at(-1)!.parts;
    expect(JSON.stringify(replies)).toContain("Invalid arguments for load_catalogue");
    expect(JSON.stringify(client.requests[2]!.contents.at(-1)!.parts)).toContain("Unknown tool no_such_tool");
    expect(r.limit).toBe("rounds");
  });

  it("sends the six tools to the model and keeps the model turn verbatim", async () => {
    const client = scripted([[{ name: "load_catalogue", args: { project_type: "website" } }], "stop"]);
    await run(client, undefined, { maxRounds: 2 });
    expect(client.requests[0]!.tools!.map((t) => t.name)).toEqual(["load_catalogue", "record_point", "challenge_points", "check_coverage", "draft_question", "finish_review"]);
    expect(client.requests[1]!.contents[1]!.role).toBe("model");
  });
});

describe("reply merge (I2, scripted model)", () => {
  it("merges with quotes from the reply only and drafts a follow-up question", async () => {
    const reply = "Hi, the deadline is 10 January. Budget is around 50k, we can discuss.";
    const events: AgentEvent[] = [];
    const client = scripted([
      [{ name: "load_catalogue", args: { project_type: "website" } }],
      [
        point("deadline", "confirmed", "Deadline: 10 January", "the deadline is 10 January"),
        point("features", "confirmed", "Page: menu page", "It needs a menu page"),
        point("budget", "unclear", "Budget around 50k", "Budget is around 50k", "UNQUANTIFIED"),
      ],
      [{ name: "draft_question", args: { decision_id: "budget", question: "Could you confirm the exact budget for the website?", point_ids: [] } }],
      "stop",
    ]);
    const r = await runReplyMerge(BAKERY, reply, "website", [{ id: "m1", decisionId: "deadline", status: "missing", claim: "Deadline" }], {
      client,
      skeptic: skepticFlagsLaunch,
      emit: (e) => events.push(e),
      signal: new AbortController().signal,
      limits: { maxRounds: 4 },
    });
    const pts = [...r.ctx.points.values()];
    // A quote from the original request is not evidence in a reply merge.
    expect(pts.some((p) => p.decisionId === "features")).toBe(false);
    expect(pts.find((p) => p.decisionId === "deadline")).toMatchObject({ source: "reply", quote: "the deadline is 10 January" });
    expect(pts.find((p) => p.decisionId === "budget")?.status).toBe("unclear");
    expect(events.some((e) => e.type === "question" && e.question.decisionId === "budget")).toBe(true);
  });
});

describe("Gemini helpers", () => {
  it("fills omitted nullable fields with null before rejecting", () => {
    const s = z.strictObject({ a: z.string(), b: z.string().nullable() });
    expect(parseArgs(s, { a: "x" })).toEqual({ ok: true, data: { a: "x", b: null } });
    expect(parseArgs(s, { a: 1 }).ok).toBe(false);
  });
  it("produces a schema without keys Gemini rejects", () => {
    const j = JSON.stringify(toGeminiSchema(z.strictObject({ a: z.string() })));
    expect(j).not.toContain("additionalProperties");
    expect(j).not.toContain("$schema");
  });
});
