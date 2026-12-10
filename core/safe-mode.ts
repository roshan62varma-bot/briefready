/**
 * Safe Mode (I3): a rules-only review that runs in the browser with no AI and
 * no network. Deliberately conservative: it confirms only explicit, unhedged
 * mentions, and never turns a date into a deadline (the "launch event" trap).
 */
import { decisionsFor, decisionKeywordRegex, getDecision } from "./catalogue/catalogue";
import { scanText, type Hint } from "./rules/scan";
import { segmentSentences } from "./text/segment";
import { computeCoverage, withMissing } from "./coverage";
import { fillTemplateQuestions } from "./questions";
import type { Coverage, Point, ProjectType, Question, Sentence } from "./schemas";

export interface ReviewResult {
  sentences: Sentence[];
  points: Point[];
  questions: Question[];
  coverage: Coverage;
}

/** Explicit request patterns: "<verb> a <thing>" style evidence the rules may confirm. */
const DELIVERABLE_RE =
  /(?<![\p{L}])(?:a|an|the|new|our|my)\s+((?:website|web\s?site|landing page|online store|e-?commerce site|mobile app|android app|ios app|app|logo|brand identity|visiting cards?|business cards?|poster|brochure|flyer|newsletter))(?![\p{L}])/giu;
const PAGE_RE = /(?<![\p{L}])((?:home|about(?:\s+us)?|services|portfolio|menu|contact|gallery|blog|faq|pricing|team|careers|shop|products?|booking)\s+pages?)(?![\p{L}])/giu;
const FEATURE_RE =
  /(?<![\p{L}])((?:contact form|booking (?:system|form)|online ordering|online payments?|payment gateway|shopping cart|search(?: bar)?|login|sign[- ]?up|newsletter signup|photo gallery|image gallery|google maps?|whatsapp (?:button|chat)|live chat|blog|reviews section|testimonials))(?![\p{L}])/giu;
const CONTENT_RE = /(?<![\p{L}])((?:we|i)(?:['’]ll| will)\s+(?:send|provide|share|give)\s+(?:you\s+)?(?:the\s+|all\s+)?(?:photos|images|pictures|text|content|copy|logo|videos))(?![\p{L}])/giu;
const DEADLINE_WORD_RE = /\b(deadline|due|deliver(?:ed)?\s+by|live\s+by|ready\s+by|finish(?:ed)?\s+by|done\s+by|complete(?:d)?\s+by|needed\s+by|need\s+it\s+by)\b/i;
const HEDGE_RE = /\b(if possible|maybe|might|would be nice|ideally|optional|perhaps|possibly|not sure|probably|we'll see)\b/i;

let counter = 0;
const nextId = (prefix: string) => `${prefix}${++counter}`;

function point(partial: Omit<Point, "id" | "source" | "origin" | "challenge" | "edited" | "note"> & { note?: string | null }): Point {
  return { id: nextId("r"), source: "request", origin: "rules", challenge: null, edited: false, note: partial.note ?? null, ...partial };
}

function sentenceOf(sentences: Sentence[], pos: number): Sentence | undefined {
  return sentences.find((s) => pos >= s.start && pos < s.end);
}

/** The clause (split on , ; "and" "but") around a match: a hedge only applies to its own clause. */
function clauseAround(text: string, sentence: Sentence | undefined, start: number, end: number): { start: number; text: string } | null {
  if (!sentence) return null;
  let cStart = sentence.start;
  let cEnd = sentence.end;
  for (const m of sentence.text.matchAll(/[,;]|(?:and|but|also)/gi)) {
    const pos = sentence.start + m.index!;
    if (pos + m[0].length <= start) cStart = pos + m[0].length;
    else if (pos >= end && pos < cEnd) cEnd = pos;
  }
  return { start: cStart, text: text.slice(cStart, cEnd) };
}

function overlaps(points: Point[], start: number, end: number) {
  return points.some((p) => p.spans.some((s) => start < s.end && end > s.start));
}

function pushMatch(points: Point[], text: string, sentences: Sentence[], m: RegExpMatchArray, decisionId: string, label: (s: string) => string) {
  const start = m.index! + m[0].indexOf(m[1]!);
  const end = start + m[1]!.length;
  if (overlaps(points, start, end)) return;
  const clause = clauseAround(text, sentenceOf(sentences, start), start, end);
  const hedge = clause ? clause.text.match(HEDGE_RE) : null;
  const quote = text.slice(start, end);
  if (clause && hedge) {
    const hStart = clause.start + hedge.index!;
    const qStart = Math.min(start, hStart);
    const qEnd = Math.max(end, hStart + hedge[0].length);
    points.push(point({ decisionId, status: "unclear", claim: label(quote), quote: text.slice(qStart, qEnd), spans: [{ start: qStart, end: qEnd }], reason: "CONDITIONAL" }));
  } else {
    points.push(point({ decisionId, status: "confirmed", claim: label(quote), quote, spans: [{ start, end }], reason: null }));
  }
}

/** Rules-only review of the masked request. */
export function safeModeReview(text: string, type: ProjectType): ReviewResult {
  counter = 0;
  const sentences = segmentSentences(text);
  const allowed = new Set(decisionsFor(type).map((d) => d.id));
  const pick = (id: string, fallback: string) => (allowed.has(id) ? id : fallback);
  const points: Point[] = [];

  for (const m of text.matchAll(DELIVERABLE_RE)) pushMatch(points, text, sentences, m, "deliverables", (q) => `Deliverable: ${q}`);
  for (const m of text.matchAll(PAGE_RE)) pushMatch(points, text, sentences, m, pick("pages", "deliverables"), (q) => `Page: ${q}`);
  for (const m of text.matchAll(FEATURE_RE)) {
    const isIntegration = /ordering|payment|booking|cart|whatsapp/i.test(m[1]!);
    pushMatch(points, text, sentences, m, isIntegration ? pick("integrations", "features") : "features", (q) => `Feature: ${q}`);
  }
  for (const m of text.matchAll(CONTENT_RE)) pushMatch(points, text, sentences, m, "content", (q) => `Client provides content: “${q}”`);

  // Vague terms, relative times, dates and money from the rule scan.
  for (const h of scanText(text)) {
    if (h.weak || overlaps(points, h.start, h.end)) continue;
    points.push(fromHint(h, text, sentences, allowed));
  }

  const withMissingPoints = withMissing(type, dedupeByDecisionAndSpan(points));
  const questions = fillTemplateQuestions(withMissingPoints, [], text);
  return { sentences, points: withMissingPoints, questions, coverage: computeCoverage(sentences, withMissingPoints, []) };
}

function fromHint(h: Hint, text: string, sentences: Sentence[], allowed: Set<string>): Point {
  const quote = text.slice(h.start, h.end);
  const span = [{ start: h.start, end: h.end }];
  const sentence = sentenceOf(sentences, h.start);
  // Re-target the decision when the sentence clearly talks about another one ("online ordering if possible").
  let decisionId = allowed.has(h.decisionId) ? h.decisionId : "features";
  if (h.kind === "vague" && h.categoryId === "conditional" && sentence) {
    const specific = ["integrations", "pages", "features", "cms", "seo"].find((id) => {
      const d = getDecision(id);
      return allowed.has(id) && d !== undefined && decisionKeywordRegex(d).test(sentence.text);
    });
    if (specific) decisionId = specific;
  }
  if (h.kind === "date") {
    // A date is only a deadline if the sentence says so; otherwise it stays Unclear (IMPLIED).
    const explicit = sentence ? DEADLINE_WORD_RE.test(sentence.text) && !HEDGE_RE.test(sentence.text) : false;
    return explicit
      ? point({ decisionId: "deadline", status: "confirmed", claim: `Deadline: ${quote}`, quote, spans: span, reason: null })
      : point({ decisionId: "deadline", status: "unclear", claim: `Date mentioned: ${quote} (not stated as a delivery deadline)`, quote, spans: span, reason: "IMPLIED" });
  }
  if (h.kind === "money") {
    return point({ decisionId: "budget", status: "confirmed", claim: `Budget: ${quote}`, quote, spans: span, reason: null });
  }
  return point({ decisionId, status: "unclear", claim: `“${quote}” needs clarifying`, quote, spans: span, reason: h.reason ?? "VAGUE" });
}

function dedupeByDecisionAndSpan(points: Point[]): Point[] {
  const seen = new Set<string>();
  return points.filter((p) => {
    const key = `${p.decisionId}:${p.spans.map((s) => `${s.start}-${s.end}`).join(",")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
