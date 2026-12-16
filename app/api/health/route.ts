import { connection } from "next/server";
export const maxDuration = 90;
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
  if (process.env.DIAG_RUN === "1" && !diagDone) {
    diagDone = true;
    await diagnose();
  }
  return Response.json({ agent: cache.status }, { headers: { "cache-control": "no-store" } });
}

// TEMPORARY diagnostic (remove after use): model names and the latency of a tiny call. Logs metrics only.
let diagDone = false;
async function diagnose() {
  const key = process.env.GEMINI_API_KEY ?? "";
  try {
    const r = await fetch(`${GEMINI_BASE}/models?pageSize=200`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(8000) });
    const j = (await r.json()) as { models?: { name: string }[] };
    console.info(JSON.stringify({ evt: "diag_models", names: (j.models ?? []).map((m) => m.name.replace("models/", "")).filter((n) => n.includes("gemini")) }));
  } catch (e) {
    console.info(JSON.stringify({ evt: "diag_models", error: e instanceof Error ? e.name : "x" }));
  }
  for (const model of [AGENT_MODEL, "gemini-flash-lite-latest", "gemini-2.5-flash"]) {
    const t0 = Date.now();
    try {
      const r = await fetch(`${GEMINI_BASE}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "Reply with OK." }] }], generationConfig: { maxOutputTokens: 50 } }),
        signal: AbortSignal.timeout(20000),
      });
      const t = await r.text();
      console.info(JSON.stringify({ evt: "diag_call", model, status: r.status, ms: Date.now() - t0, code: /"status":\s*"([A-Z_]+)"/.exec(t)?.[1], modelVersion: /"modelVersion":\s*"([^"]+)"/.exec(t)?.[1] }));
    } catch (e) {
      console.info(JSON.stringify({ evt: "diag_call", model, ms: Date.now() - t0, error: e instanceof Error ? e.name : "x" }));
    }
  }
}
