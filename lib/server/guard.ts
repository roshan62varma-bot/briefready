/**
 * API guards: same-origin check, per-IP rate limit, body size cap, SSE helper.
 * The rate limit is in-memory per server instance (no database by design);
 * also set a spend limit on the Anthropic account.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { AgentEvent } from "@/core/schemas";

const WINDOW_MS = 10 * 60_000;
const MAX_RUNS = Number(process.env.RATE_LIMIT_RUNS ?? 12);
const hits = new Map<string, number[]>();

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

export function rateLimited(req: Request): boolean {
  const ip = clientIp(req);
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (list.length >= MAX_RUNS) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear(); // bound memory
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

export async function readJson(req: Request, maxBytes = 64_000): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error("too_large");
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("too_large");
  return JSON.parse(text);
}

export function agentConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function makeClient(): Anthropic {
  return new Anthropic({ maxRetries: 1, timeout: 55_000 });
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
