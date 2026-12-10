/**
 * Evidence verifier (I1 · Evidence Lock).
 *
 * Every quote the agent gives is located in the source text and stored as a
 * character span. Small differences — whitespace, curly vs straight quotes,
 * dashes, letter case, or a couple of typos — are snapped to the real span;
 * anything else is rejected. The UI only ever shows the source's own
 * characters (text.slice(start, end)), so displayed quotes are exact spans by
 * construction.
 */
import { distance } from "fastest-levenshtein";

export type QuoteMatch =
  | { ok: true; start: number; end: number; method: "exact" | "normalized" | "fuzzy"; occurrences: number }
  | { ok: false; reason: "empty" | "too_long" | "ellipsis" | "not_found" | "ambiguous_fuzzy" };

export const MAX_QUOTE_CHARS = 400;

const CHAR_MAP: Record<string, string> = {
  "‘": "'", "’": "'", "‚": "'", "‛": "'", "′": "'", "`": "'",
  "“": '"', "”": '"', "„": '"', "‟": '"', "″": '"',
  "–": "-", "—": "-", "‒": "-", "−": "-",
  " ": " ", " ": " ", " ": " ", "\t": " ", "\n": " ", "\r": " ",
};

interface Normalized {
  text: string;
  /** map[i] = index in the original string of normalized char i */
  map: number[];
}

/** Lower-case, unify quotes/dashes, collapse whitespace; keeps a map back to original offsets. */
export function normalizeWithMap(input: string): Normalized {
  let text = "";
  const map: number[] = [];
  let lastWasSpace = true; // trims leading whitespace
  for (let i = 0; i < input.length; i++) {
    const raw = input[i]!;
    const ch = (CHAR_MAP[raw] ?? raw).toLowerCase();
    if (ch === " " || /\s/.test(ch)) {
      if (lastWasSpace) continue;
      text += " ";
      map.push(i);
      lastWasSpace = true;
      continue;
    }
    // toLowerCase can change length for a few characters; keep one-to-one by taking the first code unit group.
    for (const c of ch) {
      text += c;
      map.push(i);
    }
    lastWasSpace = false;
  }
  if (text.endsWith(" ")) {
    text = text.slice(0, -1);
    map.pop();
  }
  return { text, map };
}

function countOccurrences(hay: string, needle: string): number {
  let n = 0;
  let i = hay.indexOf(needle);
  while (i !== -1) {
    n++;
    i = hay.indexOf(needle, i + 1);
  }
  return n;
}

function trimQuote(q: string): string {
  // Agents sometimes wrap quotes in quotation marks; strip one matching pair.
  const t = q.trim();
  const pairs: [string, string][] = [['"', '"'], ["“", "”"], ["'", "'"], ["‘", "’"]];
  for (const [a, b] of pairs) {
    if (t.length > 2 && t.startsWith(a) && t.endsWith(b)) return t.slice(a.length, t.length - b.length).trim();
  }
  return t;
}

/**
 * Locate `quote` in `source`. Returns the exact span in `source`.
 * `preferNear` (an offset) picks the closest occurrence when a phrase repeats.
 */
export function findQuote(source: string, rawQuote: string, preferNear?: number): QuoteMatch {
  const quote = trimQuote(rawQuote);
  if (!quote) return { ok: false, reason: "empty" };
  if (quote.length > MAX_QUOTE_CHARS) return { ok: false, reason: "too_long" };
  if (/(\.\.\.|…|\[\.\.\.\])/.test(quote) && !/(\.\.\.|…)/.test(source)) return { ok: false, reason: "ellipsis" };

  // 1. Exact.
  const exact = allIndexes(source, quote);
  if (exact.length > 0) {
    const start = pickNearest(exact, preferNear);
    return { ok: true, start, end: start + quote.length, method: "exact", occurrences: exact.length };
  }

  // 2. Normalized (case, whitespace, quotes, dashes).
  const ns = normalizeWithMap(source);
  const nq = normalizeWithMap(quote).text;
  if (!nq) return { ok: false, reason: "empty" };
  const norm = allIndexes(ns.text, nq);
  if (norm.length > 0) {
    const ni = pickNearest(norm, preferNear === undefined ? undefined : toNormIndex(ns, preferNear));
    const start = ns.map[ni]!;
    const end = ns.map[ni + nq.length - 1]! + 1;
    return { ok: true, start, end, method: "normalized", occurrences: norm.length };
  }

  // 3. Fuzzy: only for quotes of 12+ chars, and only tiny edit distances.
  if (nq.length < 12) return { ok: false, reason: "not_found" };
  const maxDist = Math.min(3, Math.max(1, Math.floor(nq.length * 0.06)));
  const candidates = fuzzyCandidates(ns.text, nq);
  let best: { ni: number; len: number; d: number } | null = null;
  let tie = false;
  for (const ni of candidates) {
    for (let len = nq.length - maxDist; len <= nq.length + maxDist; len++) {
      if (len <= 0 || ni + len > ns.text.length) continue;
      const d = distance(ns.text.slice(ni, ni + len), nq);
      if (d > maxDist) continue;
      if (!best || d < best.d || (d === best.d && Math.abs(len - nq.length) < Math.abs(best.len - nq.length))) {
        tie = best !== null && d === best.d && ni !== best.ni && Math.abs(ni - best.ni) > nq.length;
        best = { ni, len, d };
      }
    }
  }
  if (!best) return { ok: false, reason: "not_found" };
  if (tie) return { ok: false, reason: "ambiguous_fuzzy" };
  const start = ns.map[best.ni]!;
  const end = ns.map[best.ni + best.len - 1]! + 1;
  return { ok: true, start, end, method: "fuzzy", occurrences: 1 };
}

function allIndexes(hay: string, needle: string): number[] {
  const out: number[] = [];
  let i = hay.indexOf(needle);
  while (i !== -1 && out.length < 50) {
    out.push(i);
    i = hay.indexOf(needle, i + 1);
  }
  return out;
}

function pickNearest(indexes: number[], near?: number): number {
  if (near === undefined) return indexes[0]!;
  return indexes.reduce((a, b) => (Math.abs(b - near) < Math.abs(a - near) ? b : a));
}

function toNormIndex(ns: Normalized, originalOffset: number): number {
  for (let i = 0; i < ns.map.length; i++) if (ns.map[i]! >= originalOffset) return i;
  return ns.map.length;
}

/** Candidate start positions: where the first or last 4 chars of the quote occur. Bounded for speed. */
function fuzzyCandidates(hay: string, needle: string): number[] {
  const set = new Set<number>();
  const head = needle.slice(0, 4);
  const tail = needle.slice(-4);
  let i = hay.indexOf(head);
  while (i !== -1 && set.size < 300) {
    for (let k = -3; k <= 3; k++) if (i + k >= 0) set.add(i + k);
    i = hay.indexOf(head, i + 1);
  }
  i = hay.indexOf(tail);
  while (i !== -1 && set.size < 600) {
    const s = i + tail.length - needle.length;
    for (let k = -3; k <= 3; k++) if (s + k >= 0) set.add(s + k);
    i = hay.indexOf(tail, i + 1);
  }
  return [...set].sort((a, b) => a - b);
}

/** True when `span` is a valid, non-empty range of `source`. Used by the browser re-check (defence in depth). */
export function isValidSpan(source: string, start: number, end: number): boolean {
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start && end <= source.length;
}

export { countOccurrences };
