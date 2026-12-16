import { connection } from "next/server";
import { agentConfigured } from "@/lib/server/guard";
import { GEMINI_BASE } from "@/core/agent/llm";
import { AGENT_MODEL } from "@/core/agent/run";

let cache: { at: number; status: "ready" | "unreachable" } | null = null;

/** GET /api/health — is the model reachable? Drives the Safe Mode banner. Spends no tokens. */
export async function GET() {
  await connection();
  if (!agentConfigured()) return Response.json({ agent: "unconfigured" }, { headers: { "cache-control": "no-store" } });
  if (!cache || Date.now() - cache.at > 60_000) {
    try {
      // Model metadata lookup: confirms the key and model are valid without generating anything.
      const res = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(AGENT_MODEL)}`, {
        headers: { "x-goog-api-key": process.env.GEMINI_API_KEY ?? "" },
        signal: AbortSignal.timeout(5000),
      });
      cache = { at: Date.now(), status: res.ok ? "ready" : "unreachable" };
    } catch {
      cache = { at: Date.now(), status: "unreachable" };
    }
  }
  return Response.json({ agent: cache.status }, { headers: { "cache-control": "no-store" } });
}
