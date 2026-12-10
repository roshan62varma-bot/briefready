import { segmentSentences } from "../text/segment";
import type { AgentEvent, Point, ProjectType, Question, RunStats, Sentence } from "../schemas";

export type SourceKind = "request" | "reply";

export interface ExistingPoint {
  id: string;
  decisionId: string;
  status: Point["status"];
  claim: string;
}

/** Mutable state of one agent run. Owned by the tools; never persisted on the server. */
export interface RunContext {
  /** The text being analysed (masked request, or masked client reply). */
  source: string;
  sourceKind: SourceKind;
  /** Text that client questions may draw facts from (request + reply). */
  factsText: string;
  sentences: Sentence[];
  type: ProjectType;
  catalogueLoaded: boolean;
  points: Map<string, Point>;
  questions: Map<string, Question>;
  noRequirement: Set<number>;
  /** Span keys ("start-end") the skeptic objected to: they can never be re-confirmed. */
  skepticDemoted: Set<string>;
  skepticFailures: number;
  /** Decisions whose last record_point was rejected (to count self-corrections). */
  pendingFix: Set<string>;
  coverageChecked: boolean;
  emittedMissing: Set<string>;
  existing: ExistingPoint[];
  finished: boolean;
  round: number;
  nextId: number;
  stats: RunStats;
  emit: (e: AgentEvent) => void;
}

export function emptyStats(): RunStats {
  return { rounds: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, ms: 0, quotesVerified: 0, quotesRejected: 0, quotesFixed: 0, pointsDemoted: 0, pointsChallenged: 0 };
}

export function createContext(opts: {
  source: string;
  sourceKind: SourceKind;
  factsText?: string;
  type: ProjectType;
  existing?: ExistingPoint[];
  emit: (e: AgentEvent) => void;
}): RunContext {
  return {
    source: opts.source,
    sourceKind: opts.sourceKind,
    factsText: opts.factsText ?? opts.source,
    sentences: segmentSentences(opts.source),
    type: opts.type,
    catalogueLoaded: false,
    points: new Map(),
    questions: new Map(),
    noRequirement: new Set(),
    skepticDemoted: new Set(),
    skepticFailures: 0,
    pendingFix: new Set(),
    coverageChecked: false,
    emittedMissing: new Set(),
    existing: opts.existing ?? [],
    finished: false,
    round: 0,
    nextId: 1,
    stats: emptyStats(),
    emit: opts.emit,
  };
}

export const spanKey = (s: { start: number; end: number }) => `${s.start}-${s.end}`;
