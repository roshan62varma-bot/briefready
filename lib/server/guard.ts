/**
 * API guards: same-origin check, per-IP rate limit, body size cap, SSE helper.
 * The rate limit is in-memory per server instance (no database by design);
 * the Gemini free tier also caps requests per minute on Google's side.
 */
import { createGeminiClient, type LlmClient } from "@/core/agent/llm";
import type { AgentEvent } from "@/core/schemas";

const WINDOW_MS = 10 * 60_000;
const MAX_RUNS = Number(process.env.RATE_LIMIT_RUNS ?? 12);
/** Backstop across all clients of this instance, in case per-IP identity is spoofed. */
const MAX_GLOBAL_RUNS = Number(process.env.RATE_LIMIT_GLOBAL_RUNS ?? 300);
const MAX_TRACKED = 5000;
const hits = new Map<string, number[]>();
let globalHits: number[] = [];

/**
 * Client identity for rate limiting. Prefers the address set by the hosting
 * proxy (Vercel sets x-real-ip / x-vercel-forwarded-for); otherwise the
 * right-most X-Forwarded-For hop (added by our own proxy), never the
 * client-controlled left-most value.
 */
export function clientIp(req: Request): string {
  // Platform headers are only trustworthy behind that platform's proxy, which overwrites them.
  if (process.env.VERCEL) {
    const platform = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip");
    if (platform) return platform.split(",")[0]!.trim();
  }
  const hops = (req.headers.get("x-forwarded-for") ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  return hops.at(-1) ?? "unknown";
}

function prune(now: number) {
  globalHits = globalHits.filter((t) => now - t < WINDOW_MS);
  if (hits.size <= MAX_TRACKED) return;
  for (const [ip, list] of hits) if (list.every((t) => now - t >= WINDOW_MS)) hits.delete(ip);
  // Still too many: evict the least recently active (Map keeps insertion order; active IPs are re-inserted).
  for (const ip of hits.keys()) {
    if (hits.size <= MAX_TRACKED) break;
    hits.delete(ip);
  }
}

export function rateLimited(req: Request): boolean {
  const now = Date.now();
  prune(now);
  if (globalHits.length >= MAX_GLOBAL_RUNS) return true;
  const ip = clientIp(req);
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  hits.delete(ip);
  if (list.length >= MAX_RUNS) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  globalHits.push(now);
  return false;
}

/** Reject cross-site POSTs so other sites cannot spend our model budget. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return req.headers.get("sec-fetch-site") !== "cross-site";
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}

/** Read a JSON body with a hard byte cap, counted while streaming (Content-Length is not trusted). */
export async function readJson(req: Request, maxBytes = 64_000): Promise<unknown> {
  const declared = req.headers.get("content-length");
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) throw new Error("too_large");
  if (!req.body) throw new Error("empty");
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("too_large");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

export function agentConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function makeClient(): LlmClient {
  return createGeminiClient(process.env.GEMINI_API_KEY ?? "", { retries: 1, timeoutMs: 55_000 });
}

export function jsonError(status: number, code: string, message: string) {
  return Response.json({ error: code, message }, { status, headers: { "cache-control": "no-store" } });
}

/** Stream events as Server-Sent Events. `run` receives an emit function and the abort signal. */
export function sseResponse(req: Request, run: (emit: (e: AgentEvent) => void, signal: AbortSignal) => Promise<void>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };
      const emit = (e: AgentEvent) => send(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      const heartbeat = setInterval(() => send(": keep-alive\n\n"), 10_000);
      try {
        await run(emit, req.signal);
      } catch {
        emit({ type: "error", code: "agent_failed", message: "The agent failed. Safe Mode results are shown instead." });
      } finally {
        clearInterval(heartbeat);
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" },
  });
}

/** Metrics only — request text is never logged. */
export function logRun(kind: string, data: Record<string, unknown>) {
  console.info(JSON.stringify({ evt: "run", kind, ...data }));
}
