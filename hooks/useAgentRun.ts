"use client";
/**
 * Typed SSE client for /api/agent and /api/agent/reply. One AbortController
 * stops the run end to end (the server aborts the model call when the
 * request is cancelled). Falls back to Safe Mode when the agent is
 * unavailable, rate-limited, offline or fails.
 */
import { useCallback, useRef } from "react";
import { AgentEventSchema, type AgentEvent, type Point, type Question } from "@/core/schemas";
import { safeModeReview } from "@/core/safe-mode";
import { computeCoverage, withMissing } from "@/core/coverage";
import { fillTemplateQuestions } from "@/core/questions";
import { isValidSpan } from "@/core/verifier/quote";
import { useStore, type Draft, type TraceItem } from "@/lib/store";

async function* readSse(res: Response): AsyncGenerator<AgentEvent> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n\n")) !== -1) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = block
        .split("\n")
        .filter((l) => l.startsWith("data: "))
        .map((l) => l.slice(6))
        .join("\n");
      if (!data) continue;
      const parsed = AgentEventSchema.safeParse(JSON.parse(data));
      if (parsed.success) yield parsed.data;
    }
  }
}

/** Defence in depth: the browser re-checks every quote against the text it came from. */
export function verifiedPoint(p: Point, source: string): boolean {
  if (p.status === "missing") return p.spans.length === 0 && p.quote === null;
  if (!p.quote || p.spans.length === 0) return false;
  const s = p.spans[0]!;
  return p.spans.every((x) => isValidSpan(source, x.start, x.end)) && source.slice(s.start, s.end) === p.quote;
}

function traceFrom(e: AgentEvent, n: number): TraceItem | null {
  const id = `t${n}`;
  switch (e.type) {
    case "plan":
      return { id, kind: "plan", text: `Plan: ${e.projectType.replace("_", " ")} request · ${e.sentences} sentences to account for · ${e.decisions} decisions to check${e.note ? ` · ${e.note}` : ""}` };
    case "tool_call":
      return { id, kind: "call", name: e.name, text: e.summary, round: e.round };
    case "tool_result":
      return { id, kind: "result", name: e.name, text: e.summary, verdict: e.verdict, ok: e.ok, round: e.round };
    case "note":
      return { id, kind: "note", text: e.text };
    case "done":
      return { id, kind: "done", text: e.finished ? `Goal check passed · ${e.stats.rounds} rounds · ${(e.stats.ms / 1000).toFixed(1)} s` : `Stopped (${e.limit ?? "unknown"}) · verified results kept${e.filledByRules ? " · Safe Mode filled the rest" : ""}` };
    case "error":
      return { id, kind: "error", text: e.message };
    default:
      return null;
  }
}

export function safeModeDraft(d: Draft, message: string): Draft {
  const r = safeModeReview(d.masked, d.type);
  return { ...d, sentences: r.sentences, points: r.points, questions: r.questions, coverage: r.coverage, run: { mode: "safe", status: "done", limit: null, filledByRules: true, stats: null, message } };
}

export function useAgentRun() {
  const controller = useRef<AbortController | null>(null);
  const update = useStore((s) => s.update);

  const stop = useCallback(() => controller.current?.abort(), []);

  const analyse = useCallback(
    async (draft: Draft, opts: { agent?: boolean } = {}) => {
      const id = draft.id;
      const ctl = new AbortController();
      controller.current = ctl;
      const fallback = (message: string) => update(id, (d) => safeModeDraft(d, message));

      if (typeof navigator !== "undefined" && !navigator.onLine) return fallback("You’re offline, so the rule engine reviewed this request.");
      if (opts.agent === false) return fallback("The AI agent isn’t available on this server, so the rule engine reviewed this request.");
      update(id, (d) => ({ ...d, points: [], questions: [], trace: [], coverage: null, run: { mode: "agent", status: "running", limit: null, filledByRules: false, stats: null, message: null } }));

      let res: Response;
      try {
        res = await fetch("/api/agent", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: draft.masked, projectType: draft.typeChoice }), signal: ctl.signal });
      } catch {
        return fallback(ctl.signal.aborted ? "Stopped. Showing the rule engine’s results." : "The AI agent couldn’t be reached, so the rule engine reviewed this request.");
      }
      if (!res.ok || !res.body) {
        const msg = res.status === 503 ? "The AI agent isn’t available on this server, so the rule engine reviewed this request." : res.status === 429 ? "Too many reviews in a short time, so the rule engine reviewed this one. Try the agent again in a few minutes." : "The AI agent didn’t respond, so the rule engine reviewed this request.";
        return fallback(msg);
      }

      let n = 0;
      let rejected = 0;
      try {
        for await (const e of readSse(res)) {
          const t = traceFrom(e, n++);
          update(id, (d) => {
            let next: Draft = t ? { ...d, trace: [...d.trace, t] } : d;
            if (e.type === "plan") next = { ...next, type: e.projectType };
            if (e.type === "point") {
              if (!verifiedPoint(e.point, d.masked)) {
                rejected++;
                return { ...next, trace: [...next.trace, { id: `x${n}`, kind: "error", text: `Browser re-check rejected a point (${e.point.id}): quote is not an exact span.` }] };
              }
              const rest = next.points.filter((p) => p.id !== e.point.id);
              next = { ...next, points: [...rest, e.point] };
            }
            if (e.type === "point_removed") next = { ...next, points: next.points.filter((p) => p.id !== e.id) };
            if (e.type === "question") next = { ...next, questions: [...next.questions.filter((q) => q.id !== e.question.id), e.question] };
            if (e.type === "coverage") next = { ...next, coverage: e.coverage };
            if (e.type === "done") next = { ...next, run: { mode: "agent", status: "done", limit: e.limit, filledByRules: e.filledByRules, stats: e.stats, message: rejected ? `${rejected} point(s) failed the browser re-check and were dropped.` : null } };
            return next;
          });
        }
      } catch {
        // Stream cut (Stop, network drop): keep verified partial results, fill the rest with rules.
        update(id, (d) => {
          const pts = withMissing(d.type, d.points.filter((p) => p.status !== "missing"));
          const qs = fillTemplateQuestions(pts, d.questions, d.masked);
          return { ...d, points: pts, questions: qs, coverage: computeCoverage(d.sentences, pts, []), run: { ...d.run, status: "done", limit: ctl.signal.aborted ? "stopped" : "error", filledByRules: true, message: ctl.signal.aborted ? "Stopped. Verified results kept; open items filled by rules." : "Connection lost. Verified results kept; open items filled by rules." } };
        });
      }
      update(id, (d) => (d.run.status === "running" ? { ...d, run: { ...d.run, status: "done", limit: d.run.limit ?? "error" } } : d));
    },
    [update],
  );

  const mergeReply = useCallback(
    async (draft: Draft, reply: { original: string; masked: string; maskEntries: Draft["maskEntries"] }) => {
      const id = draft.id;
      const ctl = new AbortController();
      controller.current = ctl;
      update(id, (d) => ({ ...d, reply: { ...reply, proposals: [], followUps: [], decided: {}, status: "running", message: null, trace: [] } }));
      const fail = (message: string) => update(id, (d) => (d.reply ? { ...d, reply: { ...d.reply, status: "error", message } } : d));
      let res: Response;
      try {
        res = await fetch("/api/agent/reply", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ request: draft.masked, reply: reply.masked, projectType: draft.type, points: draft.points.slice(0, 80).map((p) => ({ id: p.id.slice(0, 64), decisionId: p.decisionId, status: p.status, claim: p.claim.slice(0, 300) })) }),
          signal: ctl.signal,
        });
      } catch {
        return fail("Could not reach the agent. You can still edit the brief by hand.");
      }
      if (!res.ok || !res.body) return fail(res.status === 503 ? "Merging a reply needs the AI agent, which isn’t available on this server. You can still edit the brief by hand." : "The follow-up agent is unavailable right now.");
      let n = 0;
      try {
        for await (const e of readSse(res)) {
          const t = traceFrom(e, n++);
          update(id, (d) => {
            if (!d.reply) return d;
            let r = t ? { ...d.reply, trace: [...d.reply.trace, t] } : d.reply;
            if (e.type === "point" && e.point.source === "reply" && verifiedPoint(e.point, reply.masked)) r = { ...r, proposals: [...r.proposals.filter((p) => p.id !== e.point.id), e.point] };
            if (e.type === "question") r = { ...r, followUps: [...r.followUps.filter((q) => q.id !== e.question.id), e.question as Question] };
            if (e.type === "done") r = { ...r, status: "done" };
            return { ...d, reply: r };
          });
        }
      } catch {
        /* keep what arrived */
      }
      update(id, (d) => (d.reply && d.reply.status === "running" ? { ...d, reply: { ...d.reply, status: "done" } } : d));
    },
    [update],
  );

  return { analyse, mergeReply, stop };
}
