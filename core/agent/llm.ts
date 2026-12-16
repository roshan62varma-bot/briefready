/**
 * Minimal Google Gemini client (REST, no SDK) plus a provider-neutral tool type.
 * Round 3 plan change: Gemini's free tier replaces Claude so the live demo costs
 * nothing. The honesty guarantees do not depend on the model: they live in the
 * tools, the verifier and the gate.
 */
import { z } from "zod";

export const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";

export type Part =
  | { text: string; thought?: boolean; thoughtSignature?: string }
  | { functionCall: { name: string; args?: Record<string, unknown>; id?: string }; thoughtSignature?: string }
  | { functionResponse: { name: string; response: Record<string, unknown>; id?: string } };

export interface Content {
  role: "user" | "model";
  parts: Part[];
}

export interface FunctionDeclaration {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

export interface GenerateRequest {
  model: string;
  system: string;
  contents: Content[];
  tools?: FunctionDeclaration[];
  /** JSON output: the model must return JSON matching this schema. */
  responseJsonSchema?: Record<string, unknown>;
  maxOutputTokens?: number;
  /** Thinking depth. Low keeps each call fast enough for the 60 s run limit. */
  thinking?: "minimal" | "low" | "medium" | "high";
}

export interface GenerateResult {
  content: Content;
  finishReason: string;
  usage: { input: number; cached: number; output: number };
}

/** Anything that can generate: the real Gemini client, or a scripted one in tests. */
export interface LlmClient {
  generate(req: GenerateRequest, signal: AbortSignal): Promise<GenerateResult>;
}

export class LlmError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** Finish reasons that mean the model declined (counted as a refusal, like Claude's stop_reason). */
export const REFUSAL_REASONS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"]);

/** Strip JSON-Schema keys Gemini's function declarations do not need. Zod still validates strictly on our side. */
export function toGeminiSchema(schema: z.ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { target: "draft-7", io: "input" }) as Record<string, unknown>;
  const clean = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(clean);
    if (v && typeof v === "object") {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v)) {
        if (k === "$schema" || k === "additionalProperties") continue;
        out[k] = clean(val);
      }
      return out;
    }
    return v;
  };
  return clean(raw) as Record<string, unknown>;
}

/** Models that rejected thinkingLevel (older generations): we stop sending it to them. */
const noThinkingLevel = new Set<string>();

export function createGeminiClient(apiKey: string, opts: { timeoutMs?: number; retries?: number } = {}): LlmClient {
  const timeoutMs = opts.timeoutMs ?? 55_000;
  const retries = opts.retries ?? 1;
  return {
    async generate(req, signal) {
      const thinking = req.thinking ?? ((process.env.GEMINI_THINKING as GenerateRequest["thinking"]) || "low");
      const body = {
        systemInstruction: { parts: [{ text: req.system }] },
        contents: req.contents,
        ...(req.tools?.length ? { tools: [{ functionDeclarations: req.tools }], toolConfig: { functionCallingConfig: { mode: "AUTO" } } } : {}),
        generationConfig: {
          maxOutputTokens: req.maxOutputTokens ?? 8192,
          ...(noThinkingLevel.has(req.model) ? {} : { thinkingConfig: { thinkingLevel: thinking } }),
          ...(req.responseJsonSchema ? { responseMimeType: "application/json", responseJsonSchema: req.responseJsonSchema } : {}),
        },
      };
      for (let attempt = 0; ; attempt++) {
        const t0 = Date.now();
        // Metrics only (never the request or response text).
        const metric = (data: Record<string, unknown>) => console.info(JSON.stringify({ evt: "llm", model: req.model, attempt, ms: Date.now() - t0, ...data }));
        let res: Response;
        try {
          res = await fetch(`${GEMINI_BASE}/models/${encodeURIComponent(req.model)}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify(body),
          signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
          });
        } catch (err) {
          metric({ status: "fetch_failed", error: err instanceof Error ? err.name : "unknown" });
          throw err;
        }
        if (res.ok) {
          const data = (await res.json()) as {
            candidates?: { content?: Content; finishReason?: string }[];
            promptFeedback?: { blockReason?: string };
            usageMetadata?: { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
          };
          const c = data.candidates?.[0];
          const u = data.usageMetadata ?? {};
          metric({ status: res.status, finish: c?.finishReason, parts: c?.content?.parts?.length ?? 0, in: u.promptTokenCount, out: u.candidatesTokenCount, think: u.thoughtsTokenCount });
          return {
            content: { role: "model", parts: c?.content?.parts ?? [] },
            finishReason: c?.finishReason ?? data.promptFeedback?.blockReason ?? "OTHER",
            usage: { input: u.promptTokenCount ?? 0, cached: u.cachedContentTokenCount ?? 0, output: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) },
          };
        }
        const detail = await res.text().catch(() => "");
        metric({ status: res.status, code: /"status":\s*"([A-Z_]+)"/.exec(detail)?.[1], thinkingField: /thinking/i.test(detail) });
        // Older models reject thinkingLevel: drop it and retry once (not counted as a retry).
        if (res.status === 400 && /thinking/i.test(detail) && !noThinkingLevel.has(req.model)) {
          noThinkingLevel.add(req.model);
          delete (body.generationConfig as Record<string, unknown>).thinkingConfig;
          attempt--;
          continue;
        }
        // Free tier: one short retry on rate limit or overload; never log the body (it may echo the request).
        if ((res.status === 429 || res.status === 503 || res.status === 500) && attempt < retries && !signal.aborted) {
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        // Google's status code word only (e.g. RESOURCE_EXHAUSTED); the body is never logged in full.
        const code = /"status":\s*"([A-Z_]+)"/.exec(detail)?.[1];
        throw new LlmError(res.status, `Model API error ${res.status}${code ? ` ${code}` : ""}`);
      }
    },
  };
}

/** A tool the agent can call: strict Zod input, validated by us before it runs. */
export interface AgentTool {
  name: string;
  description: string;
  inputSchema: z.ZodType;
  run: (input: never) => Promise<string>;
}

export function defineTool<S extends z.ZodType>(t: { name: string; description: string; inputSchema: S; run: (input: z.infer<S>) => Promise<string> }): AgentTool {
  return t as unknown as AgentTool;
}

export function declarations(tools: AgentTool[]): FunctionDeclaration[] {
  return tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: toGeminiSchema(t.inputSchema) }));
}
