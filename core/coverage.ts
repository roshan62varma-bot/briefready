/**
 * Coverage (G2 · Nothing dropped) and Missing detection (code, never the model).
 */
import { decisionsFor, type Decision } from "./catalogue/catalogue";
import { isTrivialSentence, sentencesOverlapping } from "./text/segment";
import type { Coverage, Point, ProjectType, Sentence } from "./schemas";

export function computeCoverage(sentences: Sentence[], points: Point[], noRequirement: Iterable<number>): Coverage {
  const noReq = new Set(noRequirement);
  for (const s of sentences) if (isTrivialSentence(s.text)) noReq.add(s.index);
  const linked = new Set<number>();
  for (const p of points) {
    if (p.source === "reply" || p.status === "missing") continue; // reply spans index the reply, not the request
    for (const span of p.spans) for (const i of sentencesOverlapping(sentences, span.start, span.end)) linked.add(i);
  }
  const unlinked = sentences.map((s) => s.index).filter((i) => !linked.has(i) && !noReq.has(i));
  return {
    total: sentences.length,
    linked: [...linked].sort((a, b) => a - b),
    noRequirement: [...noReq].filter((i) => !linked.has(i) && i < sentences.length).sort((a, b) => a - b),
    unlinked,
  };
}

/** Decisions of this project type with no point at all (any status, any source). */
export function missingDecisions(type: ProjectType, points: Point[]): Decision[] {
  const covered = new Set(points.filter((p) => p.status !== "missing").map((p) => p.decisionId));
  return decisionsFor(type).filter((d) => !covered.has(d.id));
}

export function missingPointId(decisionId: string): string {
  return `missing:${decisionId}`;
}

/** Build the Missing points for the current state. Deterministic: same input, same Missing list. */
export function buildMissingPoints(type: ProjectType, points: Point[]): Point[] {
  return missingDecisions(type, points).map((d) => ({
    id: missingPointId(d.id),
    decisionId: d.id,
    status: "missing" as const,
    claim: d.label,
    quote: null,
    spans: [],
    reason: null,
    note: "Not mentioned in request",
    source: "request" as const,
    origin: "rules" as const,
    challenge: null,
    edited: false,
  }));
}

/** Replace all Missing points with a freshly computed set. */
export function withMissing(type: ProjectType, points: Point[]): Point[] {
  const present = points.filter((p) => p.status !== "missing");
  return [...present, ...buildMissingPoints(type, present)];
}

/** Share of points already confirmed (plan §5.1 F3), 0–100. */
export function readiness(points: Point[]): number {
  if (points.length === 0) return 0;
  const confirmed = points.filter((p) => p.status === "confirmed").length;
  return Math.round((confirmed / points.length) * 100);
}
