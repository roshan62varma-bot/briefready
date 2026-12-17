/**
 * The agent loop: a Gemini model (free tier; Round 3 plan change from Claude
 * Opus 5.5) calling our six tools in a self-hosted loop, with hard limits
 * (10 tool rounds, a token budget, 60 s). Tool inputs are validated with Zod
 * before they run. On a limit, verified partial results are kept and Safe Mode
 * fills the rest. Stateless: nothing is stored after the run.
 */
import { z } from "zod";
import { decisionsFor, detectProjectType } from "../catalogue/catalogue";
import { buildMissingPoints, computeCoverage } from "../coverage";
import { fillTemplateQuestions } from "../questions";
import { scanText } from "../rules/scan";
import { safeModeReview } from "../safe-mode";
import type { AgentEvent, LimitReason, Point, ProjectType } from "../schemas";
import { createContext, type ExistingPoint, type RunContext } from "./context";
import { LlmError, REFUSAL_REASONS, declarations, type AgentTool, type Content, type LlmClient, type Part } from "./llm";
import { REPLY_SYSTEM, REVIEW_SYSTEM, replyUserMessage, reviewUserMessage } from "./prompt";
import { createSkeptic, type Skeptic } from "./skeptic";
import { createTools } from "../tools/tools";

export const AGENT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

export interface AgentLimits {
  maxRounds: number;
  timeMs: number;
  tokenBudget: number;
}

export const DEFAULT_LIMITS: AgentLimits = { maxRounds: 10, timeMs: 60_000, tokenBudget: 400_000 };

export interface RunOptions {
  client: LlmClient;
  emit: (e: AgentEvent) => void;
  signal: AbortSignal;
  limits?: Partial<AgentLimits>;
  skeptic?: Skeptic;
  model?: string;
}

export interface RunSummary {
  finished: boolean;
  limit: LimitReason | null;
  filledByRules: boolean;
  ctx: RunContext;
}

/**
 * Validate the model's arguments strictly. Gemini sometimes omits a nullable
 * field instead of sending null, so missing top-level keys are retried as null.
 */
export function parseArgs(schema: z.ZodType, args: Record<string, unknown>): { ok: true; data: unknown } | { ok: false; error: string } {
  const first = schema.safeParse(args);
  if (first.success) return { ok: true, data: first.data };
  if (schema instanceof z.ZodObject) {
    const filled = { ...args };
    for (const k of Object.keys(schema.shape)) if (!(k in filled)) filled[k] = null;
    const second = schema.safeParse(filled);
    if (second.success) return { ok: true, data: second.data };
  }
  return { ok: false, error: z.prettifyError(first.error).slice(0, 600) };
}

async function callTool(tools: AgentTool[], name: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return { error: `Unknown tool ${name}. Use one of: ${tools.map((t) => t.name).join(", ")}.` };
  const parsed = parseArgs(tool.inputSchema, args);
  if (!parsed.ok) return { error: `Invalid arguments for ${name}: ${parsed.error}` };
  const out = await tool.run(parsed.data as never);
  try {
    const v = JSON.parse(out) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : { result: v };
  } catch {
    return { result: out };
  }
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
  const decls = declarations(tools);
  const model = opts.model ?? AGENT_MODEL;
  // Privacy: the history lives only in this function for the length of the run.
  const contents: Content[] = [{ role: "user", parts: [{ text: userMessage }] }];
  let limit: LimitReason | null = null;

  try {
    while (!ctx.finished) {
      if (ctx.round >= limits.maxRounds) {
        limit = "rounds";
        break;
      }
      const r = await opts.client.generate({ model, system, contents, tools: decls, maxOutputTokens: 8192 }, controller.signal);
      ctx.round++;
      ctx.stats.rounds = ctx.round;
      ctx.stats.inputTokens += r.usage.input;
      ctx.stats.cacheReadTokens += r.usage.cached;
      ctx.stats.outputTokens += r.usage.output;
      if (REFUSAL_REASONS.has(r.finishReason)) {
        limit = "refusal";
        break;
      }
      // Keep the model turn exactly as returned (thought signatures must round-trip).
      contents.push(r.content);
      const calls = r.content.parts.filter((p): p is Extract<Part, { functionCall: unknown }> => "functionCall" in p);
      if (calls.length === 0) {
        if (ctx.finished) break;
        // The model stopped talking without passing the goal check: nudge once per round.
        contents.push({ role: "user", parts: [{ text: "The review is not finished. Continue with the tools and call finish_review when every exit check passes." }] });
        continue;
      }
      const responses: Part[] = [];
      for (const c of calls) {
        if (controller.signal.aborted) break;
        const response = await callTool(tools, c.functionCall.name, c.functionCall.args ?? {});
        responses.push({ functionResponse: { name: c.functionCall.name, response, ...(c.functionCall.id ? { id: c.functionCall.id } : {}) } });
      }
      contents.push({ role: "user", parts: responses });
      if (ctx.stats.inputTokens + ctx.stats.outputTokens > limits.tokenBudget && !ctx.finished) {
        limit = "tokens";
        break;
      }
    }
  } catch (err) {
    if (timedOut) {
      limit = "time";
      ctx.emit({ type: "note", text: `Time limit reached after ${ctx.round} model round(s). Keeping verified results; Safe Mode fills the rest.` });
    }
    else if (opts.signal.aborted) limit = "stopped";
    else {
      limit = "error";
      const msg =
        err instanceof LlmError && err.status === 429
          ? "The AI's free usage limit is reached for now (Gemini free tier). Try again later"
          : err instanceof LlmError
            ? err.message
            : "Agent error";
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
