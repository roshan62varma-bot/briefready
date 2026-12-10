import { connection } from "next/server";
import { agentConfigured, makeClient } from "@/lib/server/guard";
import { AGENT_MODEL } from "@/core/agent/run";

let cache: { at: number; status: "ready" | "unreachable" } | null = null;

/** GET /api/health — is the model reachable? Drives the Safe Mode banner. Spends no tokens. */
export async function GET() {
  await connection();
  if (!agentConfigured()) return Response.json({ agent: "unconfigured" }, { headers: { "cache-control": "no-store" } });
  if (!cache || Date.now() - cache.at > 60_000) {
    try {
      await makeClient().models.retrieve(AGENT_MODEL, {}, { timeout: 5000, maxRetries: 0 });
      cache = { at: Date.now(), status: "ready" };
    } catch {
      cache = { at: Date.now(), status: "unreachable" };
    }
  }
  return Response.json({ agent: cache.status }, { headers: { "cache-control": "no-store" } });
}
