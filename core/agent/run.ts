/**
 * The agent loop: Claude Opus 5.5 run by the Anthropic TypeScript SDK's tool
 * runner over our six tools, with hard limits (10 tool rounds, a token budget,
 * 60 s). On a limit, verified partial results are kept and Safe Mode fills
 * the rest. Stateless: nothing is stored after the run.
 */
import Anthropic from "@anthropic-ai/sdk";
import { decisionsFor, detectProjectType } from "../catalogue/catalogue";
import { buildMissingPoints, computeCoverage } from "../coverage";
import { fillTemplateQuestions } from "../questions";
import { scanText } from "../rules/scan";
import { safeModeReview } from "../safe-mode";
import type { AgentEvent, LimitReason, Point, ProjectType } from "../schemas";
import { createContext, type ExistingPoint, type RunContext } from "./context";
import { REPLY_SYSTEM, REVIEW_SYSTEM, replyUserMessage, reviewUserMessage } from "./prompt";
import { createSkeptic, type Skeptic } from "./skeptic";
import { createTools } from "../tools/tools";

export const AGENT_MODEL = "claude-opus-5-5";

export interface AgentLimits {
  maxRounds: number;
  timeMs: number;
  tokenBudget: number;
}

export const DEFAULT_LIMITS: AgentLimits = { maxRounds: 10, timeMs: 60_000, tokenBudget: 400_000 };

export interface RunOptions {
  client: Anthropic;
  emit: (e: AgentEvent) => void;
  signal: AbortSignal;
  limits?: Partial<AgentLimits>;
  effort?: "low" | "medium" | "high";
  skeptic?: Skeptic;
}

export interface RunSummary {
  finished: boolean;
  limit: LimitReason | null;
  filledByRules: boolean;
  ctx: RunContext;
}

async function drive(ctx: RunContext, system: string, userMessage: string, opts: RunOptions): Promise<{ finished: boolean; limit: LimitReason | null }> {
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const started = Date.now();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, limits.timeMs);
  const onAbort = () => controller.abort();
  opts.signal.addEventListener("abort", onAbort, { once: true });

  const skeptic = opts.skeptic ?? createSkeptic(opts.client);
  const tools = createTools(ctx, skeptic, controller.signal);
  let limit: LimitReason | null = null;

  try {
    const runner = opts.client.beta.messages.toolRunner(
      {
        model: AGENT_MODEL,
        max_tokens: 16000,
        max_iterations: limits.maxRounds,
        thread: false, // privacy: send history each turn, keep no server-side thread
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        cache_control: { type: "ephemeral" },
        output_config: { effort: opts.effort ?? "medium" },
        system,
        tools,
        messages: [{ role: "user", content: userMessage }],
      },
      { signal: controller.signal },
    );

    for await (const message of runner) {
      ctx.round++;
      ctx.stats.rounds = ctx.round;
      ctx.stats.inputTokens += (message.usage.input_tokens ?? 0) + (message.usage.cache_read_input_tokens ?? 0) + (message.usage.cache_creation_input_tokens ?? 0);
      ctx.stats.cacheReadTokens += message.usage.cache_read_input_tokens ?? 0;
      ctx.stats.outputTokens += message.usage.output_tokens ?? 0;
      if (message.stop_reason === "refusal") {
        limit = "refusal";
        break;
      }
      if (ctx.stats.inputTokens + ctx.stats.outputTokens > limits.tokenBudget) {
        limit = "tokens";
        break;
      }
    }
    if (!ctx.finished && !limit && ctx.round >= limits.maxRounds) limit = "rounds";
  } catch (err) {
    if (timedOut) limit = "time";
    else if (opts.signal.aborted) limit = "stopped";
    else {
      limit = "error";
      const msg = err instanceof Anthropic.APIError ? `Model API error ${err.status ?? ""}`.trim() : "Agent error";
      ctx.emit({ type: "note", text: `${msg}. Keeping verified results; Safe Mode fills the rest.` });
    }
  } finally {
    clearTimeout(timer);
    opts.signal.removeEventListener("abort", onAbort);
    ctx.stats.ms = Date.now() - started;
  }
  return { finished: ctx.finished, limit: ctx.finished ? null : limit };
}

/** After the agent: compute Missing, fill gaps with rules if it did not finish, and add template questions. */
function finalize(ctx: RunContext, finished: boolean): boolean {
  let filled = false;
  const points = (): Point[] => [...ctx.points.values()];

  if (!finished && ctx.sourceKind === "request") {
    const rules = safeModeReview(ctx.source, ctx.type).points.filter((p) => p.status !== "missing");
    for (const p of rules) {
      const covered = points().some((x) => x.decisionId === p.decisionId || x.spans.some((s) => p.spans.some((r) => r.start < s.end && r.end > s.start)));
      if (covered) continue;
      // Rules never confirm on the agent path's behalf: anything they add is Unclear unless it is plainly explicit.
      const id = `rf${ctx.nextId++}`;
      const next = { ...p, id };
      ctx.points.set(id, next);
      ctx.emit({ type: "point", point: next });
      filled = true;
    }
    // Vague words the agent never reached.
    for (const h of scanText(ctx.source).filter((x) => !x.weak && x.reason)) {
      if (points().some((x) => x.spans.some((s) => h.start < s.end && h.end > s.start))) continue;
      const id = `rf${ctx.nextId++}`;
      const p: Point = { id, decisionId: decisionsFor(ctx.type).some((d) => d.id === h.decisionId) ? h.decisionId : "features", status: "unclear", claim: `“${h.text}” needs clarifying`, quote: ctx.source.slice(h.start, h.end), spans: [{ start: h.start, end: h.end }], reason: h.reason, note: null, source: "request", origin: "rules", challenge: null, edited: false };
      ctx.points.set(id, p);
      ctx.emit({ type: "point", point: p });
      filled = true;
    }
  }

  if (ctx.sourceKind === "request") {
    const missing = buildMissingPoints(ctx.type, points());
    const now = new Set(missing.map((m) => m.id));
    for (const id of ctx.emittedMissing) if (!now.has(id)) ctx.emit({ type: "point_removed", id });
    for (const m of missing) if (!ctx.emittedMissing.has(m.id)) ctx.emit({ type: "point", point: m });
    ctx.emittedMissing = now;
    const all = [...points(), ...missing];
    const before = new Set(ctx.questions.keys());
    for (const q of fillTemplateQuestions(all, [...ctx.questions.values()], ctx.factsText)) {
      if (before.has(q.id)) continue;
      ctx.questions.set(q.id, q);
      ctx.emit({ type: "question", question: q });
    }
    ctx.emit({ type: "coverage", coverage: computeCoverage(ctx.sentences, points(), ctx.noRequirement) });
  }
  return filled;
}

export async function runReview(text: string, typeChoice: ProjectType | "auto", opts: RunOptions): Promise<RunSummary> {
  const detected = detectProjectType(text);
  const ctx = createContext({ source: text, sourceKind: "request", type: typeChoice === "auto" ? detected : typeChoice, emit: opts.emit });
  const { finished, limit } = await drive(ctx, REVIEW_SYSTEM, reviewUserMessage(ctx, typeChoice, detected), opts);
  if (!ctx.catalogueLoaded) ctx.emit({ type: "plan", projectType: ctx.type, sentences: ctx.sentences.length, decisions: decisionsFor(ctx.type).length, note: "Agent did not start; rules only." });
  const filledByRules = finalize(ctx, finished);
  ctx.emit({ type: "done", finished, limit, filledByRules, stats: ctx.stats });
  return { finished, limit, filledByRules, ctx };
}

export async function runReplyMerge(request: string, reply: string, type: ProjectType, existing: ExistingPoint[], opts: RunOptions): Promise<RunSummary> {
  const ctx = createContext({ source: reply, sourceKind: "reply", factsText: `${request}\n${reply}`, type, existing, emit: opts.emit });
  const { finished, limit } = await drive(ctx, REPLY_SYSTEM, replyUserMessage(ctx, request, existing), opts);
  ctx.emit({ type: "done", finished, limit, filledByRules: false, stats: ctx.stats });
  return { finished, limit, filledByRules: false, ctx };
}
