/**
 * The four-check confirmation gate (plan §4.2 step 3). A point is Confirmed
 * only if ALL of these hold:
 *   1. the agent marked it confirmed
 *   2. the quote exists in the source (exact span, see quote.ts)
 *   3. the quote has no unresolved vague / conditional / relative-time word
 *   4. every number and date in the claim appears in the quote
 * Check 4 also applies to Unclear points: a claim may never add facts.
 */
import { blockingHints } from "../rules/scan";
import type { ReasonCode, Status } from "../schemas";

export type GateVerdict = "accepted" | "demoted" | "rejected";

export interface GateResult {
  verdict: GateVerdict;
  status: Exclude<Status, "missing">;
  reason: ReasonCode | null;
  checks: { markedConfirmed: boolean; quoteFound: boolean; noVagueWord: boolean; factsMatch: boolean };
  message: string;
  blockingTerms: string[];
  unmatchedFacts: string[];
}

const NUMBER_WORDS: Record<string, string> = {
  one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9", ten: "10",
  eleven: "11", twelve: "12", fifteen: "15", twenty: "20", thirty: "30", fifty: "50", hundred: "100",
  single: "1", couple: "2", dozen: "12",
};
const MONTHS: Record<string, string> = {
  jan: "january", feb: "february", mar: "march", apr: "april", may: "may", jun: "june", jul: "july",
  aug: "august", sep: "september", sept: "september", oct: "october", nov: "november", dec: "december",
};
const MONTH_RE = /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/gi;
const WEEKDAY_RE = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi;

function canonicalMonth(m: string): string {
  const k = m.toLowerCase().slice(0, m.toLowerCase().startsWith("sept") ? 4 : 3);
  return MONTHS[k] ?? MONTHS[k.slice(0, 3)] ?? m.toLowerCase();
}

/** Facts that must be backed by the quote: numbers (digits or words), months, weekdays. */
export function extractFacts(text: string): string[] {
  const facts = new Set<string>();
  for (const m of text.matchAll(/\d+(?:[.,]\d+)*/g)) facts.add(m[0].replace(/,/g, ""));
  for (const m of text.toLowerCase().matchAll(/\b[a-z]+\b/g)) {
    const n = NUMBER_WORDS[m[0]];
    if (n) facts.add(n);
  }
  for (const m of text.matchAll(MONTH_RE)) {
    // "may" is also a verb; only count it next to a number ("15 May", "May 15").
    if (m[0].toLowerCase() === "may" && !/\d\s*$/.test(text.slice(0, m.index)) && !/^\s*\d/.test(text.slice(m.index + 3))) continue;
    facts.add(canonicalMonth(m[0]));
  }
  for (const m of text.matchAll(WEEKDAY_RE)) facts.add(m[0].toLowerCase());
  return [...facts];
}

export function unmatchedFacts(claim: string, quote: string): string[] {
  const inQuote = new Set(extractFacts(quote));
  // Explicit shorthand in the quote backs the expanded number in the claim: "50k" -> 50000, "2 lakh" -> 200000.
  for (const m of quote.matchAll(/(\d+(?:\.\d+)?)\s*k\b/gi)) inQuote.add(String(Number(m[1]) * 1000));
  for (const m of quote.matchAll(/(\d+(?:\.\d+)?)\s*(?:lakhs?|lacs?)\b/gi)) inQuote.add(String(Number(m[1]) * 100000));
  return extractFacts(claim).filter((f) => !inQuote.has(f));
}

const EVENT_RE = /\b(events?|party|parties|wedding|exhibition|expo|conference|festival|ceremony|inauguration|anniversary|trade show|fair)\b/i;
const DELIVERY_RE = /\b(deadline|due|deliver(?:y|ed)?|ready|finish(?:ed)?|complet(?:e|ed|ion)|done|live|need(?:ed|s)?|before|by|until|no later than)\b/i;

/**
 * An event date is not a delivery deadline. True when a would-be deadline only
 * gives the date of an event. If the quote is a bare date, the sentence around
 * it decides.
 */
export function isEventDateOnly(quote: string, sentence = ""): boolean {
  if (DELIVERY_RE.test(quote)) return false;
  return EVENT_RE.test(quote) || (EVENT_RE.test(sentence) && !DELIVERY_RE.test(sentence));
}

export function runGate(input: {
  status: Exclude<Status, "missing">;
  claim: string;
  quoteText: string | null;
  reason: ReasonCode | null;
}): GateResult {
  const { status, claim, quoteText } = input;
  const quoteFound = quoteText !== null && quoteText.length > 0;
  const facts = quoteFound ? unmatchedFacts(claim, quoteText!) : extractFacts(claim);
  const blocking = quoteFound ? blockingHints(quoteText!) : [];
  const checks = {
    markedConfirmed: status === "confirmed",
    quoteFound,
    noVagueWord: blocking.length === 0,
    factsMatch: facts.length === 0,
  };
  const base = { checks, blockingTerms: blocking.map((b) => b.text), unmatchedFacts: facts };

  if (!quoteFound) {
    return { ...base, verdict: "rejected", status, reason: input.reason, message: "Quote not found in the source text. Re-read the sentence and copy the words character for character." };
  }
  if (!checks.factsMatch) {
    return {
      ...base,
      verdict: "rejected",
      status,
      reason: input.reason,
      message: `The claim states ${facts.map((f) => `"${f}"`).join(", ")}, which the quote does not contain. A claim may not add numbers or dates. Rewrite the claim using only what the quote says.`,
    };
  }
  if (status === "unclear") {
    if (!input.reason) {
      return { ...base, verdict: "rejected", status, reason: null, message: "An Unclear point needs a reason code (VAGUE, CONDITIONAL, RELATIVE_TIME, UNQUANTIFIED, CONFLICT, IMPLIED or AMBIGUOUS_REF)." };
    }
    return { ...base, verdict: "accepted", status: "unclear", reason: input.reason, message: "Recorded as Unclear." };
  }
  if (!checks.noVagueWord) {
    const first = blocking[0]!;
    return {
      ...base,
      verdict: "demoted",
      status: "unclear",
      reason: first.reason ?? "VAGUE",
      message: `Demoted to Unclear (${first.reason}): the quote contains "${first.text}". If only part of the quote is vague, record the specific part as Confirmed with replace_id set to this point, and record the vague word as its own Unclear point.`,
    };
  }
  return { ...base, verdict: "accepted", status: "confirmed", reason: null, message: "Confirmed: quote verified and all four checks passed." };
}
