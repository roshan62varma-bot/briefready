/**
 * Vague-term lexicon v1 (plan, Appendix B): the safety net for "? Unclear".
 * A data file, so the team can improve quality without touching code.
 *
 * `weak` terms are too common to flag on their own in Safe Mode ("small
 * bakery" is not a vague requirement); they still show as hints.
 */
import type { ReasonCode } from "../schemas";

export interface LexiconCategory {
  id: "style" | "scope" | "time" | "quality" | "quantity" | "conditional" | "budget" | "reference";
  label: string;
  reason: ReasonCode;
  /** Catalogue decision the term usually belongs to (the agent may choose another). */
  decisionId: string;
  question: string;
  terms: string[];
  weak?: string[];
}

export const LEXICON: LexiconCategory[] = [
  {
    id: "style",
    label: "Style",
    reason: "VAGUE",
    decisionId: "style",
    question: "Can you share 2–3 examples you like?",
    terms: ["modern", "clean", "sleek", "minimal", "minimalist", "professional", "attractive", "eye-catching", "eye catching", "premium", "stylish", "trendy", "cool", "elegant", "beautiful", "fancy", "classy", "unique", "creative", "catchy", "like apple", "vibrant"],
  },
  {
    id: "scope",
    label: "Scope / effort",
    reason: "VAGUE",
    decisionId: "features",
    question: "Which items exactly, and how many?",
    terms: ["simple", "basic", "easy", "quick fix", "a few changes", "minor changes", "small changes", "standard", "normal", "usual stuff", "full-fledged", "complete solution", "everything"],
    weak: ["small", "just"],
  },
  {
    id: "time",
    label: "Time",
    reason: "RELATIVE_TIME",
    decisionId: "deadline",
    question: "What calendar date do you need it by?",
    terms: ["asap", "a.s.a.p", "quickly", "quick", "soon", "urgent", "urgently", "at the earliest", "next week", "next month", "end of month", "end of the month", "end of week", "end of the week", "this week", "this month", "right away", "immediately", "fast turnaround", "in a few days", "few weeks", "shortly", "tomorrow", "next few days"],
  },
  {
    id: "quality",
    label: "Quality",
    reason: "VAGUE",
    decisionId: "done",
    question: "How will we know it meets this?",
    terms: ["best", "high-quality", "high quality", "top quality", "user-friendly", "user friendly", "fast", "secure", "scalable", "seo-friendly", "seo friendly", "smooth", "perfect", "world-class", "robust"],
  },
  {
    id: "quantity",
    label: "Quantity",
    reason: "UNQUANTIFIED",
    decisionId: "deliverables",
    question: "What is the full list or number?",
    terms: ["some", "a few", "few", "several", "many", "a couple", "a couple of", "etc", "etc.", "and so on", "and more", "a lot of", "lots of", "multiple", "various", "bunch of"],
  },
  {
    id: "conditional",
    label: "Conditional",
    reason: "CONDITIONAL",
    decisionId: "features",
    question: "Is this in or out of this project?",
    terms: ["if possible", "maybe", "might", "would be nice", "nice to have", "ideally", "optional", "we'll see", "we will see", "perhaps", "possibly", "if you can", "if time permits", "if budget allows", "later on", "not sure", "probably"],
  },
  {
    id: "budget",
    label: "Budget",
    reason: "UNQUANTIFIED",
    decisionId: "budget",
    question: "What range should we work within?",
    terms: ["affordable", "cheap", "reasonable", "flexible", "not too expensive", "low budget", "tight budget", "budget-friendly", "budget friendly", "economical", "competitive price", "best price", "negotiable"],
  },
  {
    id: "reference",
    label: "Ambiguous reference",
    reason: "AMBIGUOUS_REF",
    decisionId: "style",
    question: "Could you share a link or name for the one you mean?",
    terms: ["like the other one", "the usual", "same as before", "like last time", "like before", "same as last time", "similar to the old one", "like we discussed", "as discussed", "you know what i mean"],
  },
];

export interface LexiconTerm {
  term: string;
  category: LexiconCategory;
  weak: boolean;
}

export const ALL_TERMS: LexiconTerm[] = LEXICON.flatMap((c) => [
  ...c.terms.map((term) => ({ term, category: c, weak: false })),
  ...(c.weak ?? []).map((term) => ({ term, category: c, weak: true })),
]).sort((a, b) => b.term.length - a.term.length); // longest first, so "if possible" beats "possible"

function escape(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One regex for the whole lexicon, word-boundary safe (Unicode aware), longest alternatives first. */
export const LEXICON_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${ALL_TERMS.map((t) => escape(t.term).replace(/\\ /g, "\\s+").replace(/ /g, "\\s+")).join("|")})(?![\\p{L}\\p{N}])`,
  "giu",
);

const TERM_INDEX = new Map(ALL_TERMS.map((t) => [t.term.toLowerCase(), t]));

export function lookupTerm(matched: string): LexiconTerm | undefined {
  return TERM_INDEX.get(matched.toLowerCase().replace(/\s+/g, " "));
}
