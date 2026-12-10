import { AgentRequestSchema } from "@/core/schemas";
import { runReview } from "@/core/agent/run";
import { agentConfigured, jsonError, logRun, makeClient, rateLimited, readJson, sameOrigin, sseResponse } from "@/lib/server/guard";

export const maxDuration = 90;

/** POST /api/agent — masked request in, typed SSE event stream out. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "forbidden", "Cross-site requests are not allowed.");
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return jsonError(400, "bad_request", "Invalid or too large request body.");
  }
  const parsed = AgentRequestSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "bad_request", "Request text is missing or longer than 8,000 characters.");
  if (!agentConfigured()) return jsonError(503, "agent_unavailable", "The AI agent is not configured. Safe Mode is used instead.");
  if (rateLimited(req)) return jsonError(429, "rate_limited", "Too many runs. Please wait a few minutes.");

  return sseResponse(req, async (emit, signal) => {
    const r = await runReview(parsed.data.text, parsed.data.projectType, {
      client: makeClient(),
      emit,
      signal,
      effort: (process.env.AGENT_EFFORT as "low" | "medium" | "high" | undefined) ?? "medium",
    });
    logRun("review", { finished: r.finished, limit: r.limit, filled: r.filledByRules, ...r.ctx.stats });
  });
}
