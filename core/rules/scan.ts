/**
 * Rule engine: instant, deterministic scan of a request (no AI).
 *  - vague terms from the lexicon
 *  - dates (chrono-node), split into absolute dates and relative times
 *  - money amounts
 * Used for instant highlights, as hints for the agent, by the confirmation
 * gate, and by Safe Mode.
 */
import * as chrono from "chrono-node";
import { LEXICON_RE, lookupTerm, type LexiconCategory } from "./lexicon";
import type { ReasonCode } from "../schemas";

export type HintKind = "vague" | "date" | "relative_date" | "money";

export interface Hint {
  kind: HintKind;
  start: number;
  end: number;
  text: string;
  reason: ReasonCode | null;
  decisionId: string;
  categoryId: LexiconCategory["id"] | "date" | "money";
  question: string;
  weak: boolean;
}

const MONTHS =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const ABSOLUTE_DATE_RE = new RegExp(`(?:\\b(?:${MONTHS})\\b|\\b\\d{1,4}[./-]\\d{1,2}[./-]\\d{1,4}\\b)`, "i");
const RELATIVE_RE =
  /\b(next|this|coming|tomorrow|today|tonight|yesterday|within|in\s+\d+|in\s+(a|one|two|three|few)|end\s+of|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|days?|weeks?|months?)\b/i;

export const MONEY_RE =
  /(?:₹|rs\.?|inr|\$|usd|€|eur|£|gbp)\s?\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|crores?|million|mn|m)?(?![\p{L}\p{N}])|\b\d[\d,]*(?:\.\d+)?\s?(?:k|lakhs?|lacs?|crores?)(?![\p{L}\p{N}])|\b\d[\d,]*(?:\.\d+)?\s?(?:rupees|dollars|usd|inr|euros?)\b/giu;

/** A fixed reference date keeps the scan deterministic (chrono only needs it for relative phrases). */
const REFERENCE_DATE = new Date(Date.UTC(2026, 0, 1));

export function scanText(text: string): Hint[] {
  const hints: Hint[] = [];

  for (const m of text.matchAll(LEXICON_RE)) {
    const entry = lookupTerm(m[0]);
    if (!entry) continue;
    hints.push({
      kind: "vague",
      start: m.index,
      end: m.index + m[0].length,
      text: m[0],
      reason: entry.category.reason,
      decisionId: entry.category.decisionId,
      categoryId: entry.category.id,
      question: entry.category.question,
      weak: entry.weak,
    });
  }

  for (const r of chrono.parse(text, REFERENCE_DATE)) {
    const start = r.index;
    const end = r.index + r.text.length;
    if (hints.some((h) => start < h.end && end > h.start)) continue; // e.g. "next week" already a lexicon hit
    // Absolute = names a month or is a numeric date; everything else ("next Friday", "in 2 weeks") is relative.
    const relative = !ABSOLUTE_DATE_RE.test(r.text);
    // Bare times ("at 5", "5pm") are not dates we care about.
    if (relative && !RELATIVE_RE.test(r.text)) continue;
    hints.push({
      kind: relative ? "relative_date" : "date",
      start,
      end,
      text: r.text,
      reason: relative ? "RELATIVE_TIME" : null,
      decisionId: "deadline",
      categoryId: "date",
      question: "What calendar date do you need it by?",
      weak: false,
    });
  }

  for (const m of text.matchAll(MONEY_RE)) {
    const start = m.index;
    const end = m.index + m[0].trimEnd().length;
    if (hints.some((h) => start < h.end && end > h.start)) continue;
    hints.push({
      kind: "money",
      start,
      end,
      text: text.slice(start, end),
      reason: null,
      decisionId: "budget",
      categoryId: "money",
      question: "What budget range should we work within?",
      weak: false,
    });
  }

  return hints.sort((a, b) => a.start - b.start || b.end - a.end);
}

/** Hints that make a quote "not confirmable" (check 3 of the confirmation gate). */
export function blockingHints(quote: string): Hint[] {
  return scanText(quote).filter((h) => (h.kind === "vague" && !h.weak) || h.kind === "relative_date");
}
