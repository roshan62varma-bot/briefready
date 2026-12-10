/**
 * Client questions: validation (no new facts) and ranking (impact on scope,
 * cost and timeline; client-mentioned topics first within a level; ≤ 7 shown).
 */
import { CRITICALITY_WEIGHT, decisionsFor, getDecision } from "./catalogue/catalogue";
import { containsMaskToken } from "./privacy/mask";
import { extractFacts } from "./verifier/gate";
import { MAX_PACK_QUESTIONS, MAX_QUESTION_WORDS, type Point, type ProjectType, type Question } from "./schemas";
import { LEXICON } from "./rules/lexicon";

export type QuestionCheck = { ok: true } | { ok: false; message: string };

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

/** A client question must be a question, ≤ 35 words, and add no numbers/dates/contacts that are not in the source. */
export function checkQuestion(text: string, sourceText: string): QuestionCheck {
  const t = text.trim();
  if (!t.includes("?")) return { ok: false, message: "It must be a question (end with a question mark)." };
  const words = wordCount(t);
  if (words > MAX_QUESTION_WORDS) return { ok: false, message: `Too long: ${words} words (max ${MAX_QUESTION_WORDS}).` };
  if (containsMaskToken(t)) return { ok: false, message: "Do not include masked contact tokens in a client question." };
  if (/[\w.+-]+@[\w-]+\.\w+|https?:\/\//i.test(t)) return { ok: false, message: "Do not include emails or links." };
  const sourceFacts = new Set(extractFacts(sourceText));
  const newFacts = extractFacts(t).filter((f) => !sourceFacts.has(f) && !["1", "2", "3"].includes(f));
  if (newFacts.length > 0) {
    return { ok: false, message: `No new facts: ${newFacts.map((f) => `"${f}"`).join(", ")} is not in the request. Ask without suggesting numbers or dates.` };
  }
  return { ok: true };
}

/** Rank: criticality, then client-mentioned first, then catalogue order. */
export function rankQuestions(questions: Question[], type: ProjectType): Question[] {
  const order = new Map(decisionsFor(type).map((d, i) => [d.id, i]));
  return [...questions].sort(
    (a, b) =>
      CRITICALITY_WEIGHT[b.criticality] - CRITICALITY_WEIGHT[a.criticality] ||
      Number(b.clientMentioned) - Number(a.clientMentioned) ||
      (order.get(a.decisionId) ?? 99) - (order.get(b.decisionId) ?? 99) ||
      a.id.localeCompare(b.id),
  );
}

export function splitPack(ranked: Question[]): { pack: Question[]; more: Question[] } {
  return { pack: ranked.slice(0, MAX_PACK_QUESTIONS), more: ranked.slice(MAX_PACK_QUESTIONS) };
}

function lexiconQuestionFor(point: Point): string | null {
  if (!point.quote) return null;
  const lower = point.quote.toLowerCase();
  const cat = LEXICON.find((c) => c.terms.some((t) => lower.includes(t)));
  return cat ? cat.question : null;
}

/** Template question for an open point (used for medium items and by Safe Mode). Always passes checkQuestion. */
export function templateQuestion(point: Point, sourceText: string): Question | null {
  const d = getDecision(point.decisionId);
  if (!d) return null;
  let text = d.question;
  if (point.status === "unclear" && point.quote) {
    const short = point.quote.length <= 60 ? point.quote : null;
    const follow = lexiconQuestionFor(point);
    if (short && !containsMaskToken(short)) {
      const candidate = `You mentioned “${short}” — ${follow ? follow.charAt(0).toLowerCase() + follow.slice(1) : d.question.charAt(0).toLowerCase() + d.question.slice(1)}`;
      if (checkQuestion(candidate, sourceText).ok) text = candidate;
    }
  }
  if (!checkQuestion(text, sourceText).ok) text = d.question;
  return {
    id: `q:${point.decisionId}`,
    decisionId: point.decisionId,
    text,
    criticality: d.criticality,
    pointIds: [point.id],
    origin: "rules",
    clientMentioned: point.status === "unclear",
  };
}

/** Open = not confirmed. Each open decision gets at most one question. */
export function openDecisionIds(points: Point[]): string[] {
  const confirmed = new Set(points.filter((p) => p.status === "confirmed").map((p) => p.decisionId));
  const open = new Set<string>();
  for (const p of points) if (p.status !== "confirmed" && !confirmed.has(p.decisionId)) open.add(p.decisionId);
  // Unclear points always need a question, even if the decision also has a confirmed part.
  for (const p of points) if (p.status === "unclear") open.add(p.decisionId);
  return [...open];
}

/** Fill in template questions for open decisions that have none. */
export function fillTemplateQuestions(points: Point[], questions: Question[], sourceText: string): Question[] {
  const have = new Set(questions.map((q) => q.decisionId));
  const out = [...questions];
  for (const decisionId of openDecisionIds(points)) {
    if (have.has(decisionId)) continue;
    const p = points.find((x) => x.decisionId === decisionId && x.status === "unclear") ?? points.find((x) => x.decisionId === decisionId);
    const q = p ? templateQuestion(p, sourceText) : null;
    if (q) {
      out.push(q);
      have.add(decisionId);
    }
  }
  return out;
}
