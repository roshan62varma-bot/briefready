/**
 * Shared, typed contract for BriefReady.
 *
 * The same Zod schemas validate agent tool calls (server), stream events
 * (server -> browser), persisted drafts (browser) and test fixtures, so the
 * pieces cannot drift apart.
 */
import { z } from "zod";

export const MAX_REQUEST_CHARS = 8000;
export const MAX_REPLY_CHARS = 6000;
export const MAX_QUESTION_WORDS = 35;
export const MAX_PACK_QUESTIONS = 7;

export const PROJECT_TYPES = ["website", "mobile_app", "branding", "content", "other"] as const;
export const ProjectTypeSchema = z.enum(PROJECT_TYPES);
export type ProjectType = z.infer<typeof ProjectTypeSchema>;

export const PROJECT_TYPE_LABELS: Record<ProjectType, string> = {
  website: "Website",
  mobile_app: "Mobile app",
  branding: "Branding / Design",
  content: "Content / Marketing",
  other: "Other",
};

export const STATUSES = ["confirmed", "unclear", "missing"] as const;
export const StatusSchema = z.enum(STATUSES);
export type Status = z.infer<typeof StatusSchema>;

export const REASON_CODES = [
  "VAGUE",
  "CONDITIONAL",
  "RELATIVE_TIME",
  "UNQUANTIFIED",
  "CONFLICT",
  "IMPLIED",
  "AMBIGUOUS_REF",
] as const;
export const ReasonCodeSchema = z.enum(REASON_CODES);
export type ReasonCode = z.infer<typeof ReasonCodeSchema>;

export const REASON_LABELS: Record<ReasonCode, string> = {
  VAGUE: "Vague wording",
  CONDITIONAL: "Conditional",
  RELATIVE_TIME: "Relative time",
  UNQUANTIFIED: "Not quantified",
  CONFLICT: "Conflict",
  IMPLIED: "Implied, not stated",
  AMBIGUOUS_REF: "Ambiguous reference",
};

/** Where a piece of information came from (G3: every field shows its source). */
export const SOURCES = ["request", "reply", "user"] as const;
export const SourceSchema = z.enum(SOURCES);
export type Source = z.infer<typeof SourceSchema>;
export const SOURCE_LABELS: Record<Source, string> = {
  request: "Request",
  reply: "Client reply",
  user: "Added by you",
};

/** Who produced a point: the agent, the rule engine (Safe Mode) or the user. */
export const ORIGINS = ["agent", "rules", "user"] as const;
export const OriginSchema = z.enum(ORIGINS);
export type Origin = z.infer<typeof OriginSchema>;

export const CRITICALITIES = ["critical", "high", "medium"] as const;
export const CriticalitySchema = z.enum(CRITICALITIES);
export type Criticality = z.infer<typeof CriticalitySchema>;

export const SpanSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
});
export type Span = z.infer<typeof SpanSchema>;

export const SentenceSchema = z.object({
  index: z.number().int().nonnegative(),
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string(),
});
export type Sentence = z.infer<typeof SentenceSchema>;

export const ChallengeSchema = z.object({
  verdict: z.enum(["stated", "inferred", "unavailable"]),
  reason: z.string().max(400),
});
export type Challenge = z.infer<typeof ChallengeSchema>;

/**
 * A single review item. Spans are character offsets into the *analysed* text
 * (the masked request, or the masked reply when source === "reply").
 * Missing points never carry a quote or spans.
 */
export const PointSchema = z.object({
  id: z.string().min(1).max(64),
  decisionId: z.string().min(1).max(64),
  status: StatusSchema,
  claim: z.string().min(1).max(300),
  quote: z.string().max(600).nullable(),
  spans: z.array(SpanSchema).max(2),
  reason: ReasonCodeSchema.nullable(),
  note: z.string().max(400).nullable(),
  source: SourceSchema,
  origin: OriginSchema,
  challenge: ChallengeSchema.nullable(),
  /** True once the user has edited the point (it is then "Added by you"). */
  edited: z.boolean(),
});
export type Point = z.infer<typeof PointSchema>;

export const QuestionSchema = z.object({
  id: z.string().min(1).max(64),
  decisionId: z.string().min(1).max(64),
  text: z.string().min(1).max(400),
  criticality: CriticalitySchema,
  pointIds: z.array(z.string().max(64)).max(10),
  origin: OriginSchema,
  /** The client mentioned this topic (an Unclear point exists), so it ranks first within its level. */
  clientMentioned: z.boolean(),
});
export type Question = z.infer<typeof QuestionSchema>;

export const CoverageSchema = z.object({
  total: z.number().int().nonnegative(),
  linked: z.array(z.number().int().nonnegative()),
  noRequirement: z.array(z.number().int().nonnegative()),
  unlinked: z.array(z.number().int().nonnegative()),
});
export type Coverage = z.infer<typeof CoverageSchema>;

export const RunStatsSchema = z.object({
  rounds: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative(),
  ms: z.number().int().nonnegative(),
  quotesVerified: z.number().int().nonnegative(),
  quotesRejected: z.number().int().nonnegative(),
  quotesFixed: z.number().int().nonnegative(),
  pointsDemoted: z.number().int().nonnegative(),
  pointsChallenged: z.number().int().nonnegative(),
});
export type RunStats = z.infer<typeof RunStatsSchema>;

export const LIMIT_REASONS = ["rounds", "time", "tokens", "refusal", "error", "stopped"] as const;
export type LimitReason = (typeof LIMIT_REASONS)[number];

/* ------------------------------------------------------------------ */
/* Stream events: server -> browser (SSE).                             */
/* ------------------------------------------------------------------ */

export const PlanEventSchema = z.object({
  type: z.literal("plan"),
  projectType: ProjectTypeSchema,
  sentences: z.number().int().nonnegative(),
  decisions: z.number().int().nonnegative(),
  note: z.string().max(600).nullable(),
});

export const ToolCallEventSchema = z.object({
  type: z.literal("tool_call"),
  round: z.number().int().nonnegative(),
  id: z.string(),
  name: z.string(),
  summary: z.string().max(400),
});

export const ToolResultEventSchema = z.object({
  type: z.literal("tool_result"),
  round: z.number().int().nonnegative(),
  id: z.string(),
  name: z.string(),
  ok: z.boolean(),
  verdict: z.enum(["accepted", "demoted", "rejected", "ok", "error", "open", "passed"]),
  summary: z.string().max(600),
});

export const PointEventSchema = z.object({ type: z.literal("point"), point: PointSchema });
export const PointRemovedEventSchema = z.object({ type: z.literal("point_removed"), id: z.string() });
export const QuestionEventSchema = z.object({ type: z.literal("question"), question: QuestionSchema });
export const QuestionRemovedEventSchema = z.object({ type: z.literal("question_removed"), id: z.string() });
export const CoverageEventSchema = z.object({ type: z.literal("coverage"), coverage: CoverageSchema });
export const NoteEventSchema = z.object({ type: z.literal("note"), text: z.string().max(600) });

export const DoneEventSchema = z.object({
  type: z.literal("done"),
  finished: z.boolean(),
  limit: z.enum(LIMIT_REASONS).nullable(),
  filledByRules: z.boolean(),
  stats: RunStatsSchema,
});

export const ErrorEventSchema = z.object({
  type: z.literal("error"),
  code: z.enum(["bad_request", "rate_limited", "agent_unavailable", "agent_failed", "aborted"]),
  message: z.string().max(400),
});

export const AgentEventSchema = z.discriminatedUnion("type", [
  PlanEventSchema,
  ToolCallEventSchema,
  ToolResultEventSchema,
  PointEventSchema,
  PointRemovedEventSchema,
  QuestionEventSchema,
  QuestionRemovedEventSchema,
  CoverageEventSchema,
  NoteEventSchema,
  DoneEventSchema,
  ErrorEventSchema,
]);
export type AgentEvent = z.infer<typeof AgentEventSchema>;

/* ------------------------------------------------------------------ */
/* API request bodies.                                                 */
/* ------------------------------------------------------------------ */

export const AgentRequestSchema = z.strictObject({
  /** Masked request text (contact details already replaced in the browser). */
  text: z.string().trim().min(1).max(MAX_REQUEST_CHARS),
  projectType: z.union([ProjectTypeSchema, z.literal("auto")]),
});
export type AgentRequest = z.infer<typeof AgentRequestSchema>;

/** The minimal brief state the follow-up agent needs. No request text beyond the masked original. */
export const ReplyStatePointSchema = z.strictObject({
  id: z.string().min(1).max(64),
  decisionId: z.string().min(1).max(64),
  status: StatusSchema,
  claim: z.string().min(1).max(300),
});

export const ReplyRequestSchema = z.strictObject({
  request: z.string().trim().min(1).max(MAX_REQUEST_CHARS),
  reply: z.string().trim().min(1).max(MAX_REPLY_CHARS),
  projectType: ProjectTypeSchema,
  points: z.array(ReplyStatePointSchema).max(80),
});
export type ReplyRequest = z.infer<typeof ReplyRequestSchema>;
