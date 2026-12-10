import { ReplyRequestSchema } from "@/core/schemas";
import { runReplyMerge } from "@/core/agent/run";
import { agentConfigured, jsonError, logRun, makeClient, rateLimited, readJson, sameOrigin, sseResponse } from "@/lib/server/guard";

export const maxDuration = 90;

/** POST /api/agent/reply — brief state + masked client reply in; proposed changes (quoted from the reply) out. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return jsonError(403, "forbidden", "Cross-site requests are not allowed.");
  let body: unknown;
  try {
    body = await readJson(req, 96_000);
  } catch {
    return jsonError(400, "bad_request", "Invalid or too large request body.");
  }
  const parsed = ReplyRequestSchema.safeParse(body);
  if (!parsed.success) return jsonError(400, "bad_request", "Reply is missing or too long.");
  if (!agentConfigured()) return jsonError(503, "agent_unavailable", "The AI agent is not configured.");
  if (rateLimited(req)) return jsonError(429, "rate_limited", "Too many runs. Please wait a few minutes.");

  return sseResponse(req, async (emit, signal) => {
    const d = parsed.data;
    const r = await runReplyMerge(d.request, d.reply, d.projectType, d.points, { client: makeClient(), emit, signal });
    logRun("reply", { finished: r.finished, limit: r.limit, ...r.ctx.stats });
  });
}
