import type { Sentence } from "../schemas";

/**
 * Split text into sentences with exact character offsets.
 *
 * Uses the built-in Intl.Segmenter (same results in Node and the browser), then
 * splits further on line breaks so bullet lists count as separate sentences.
 * Offsets always point at trimmed, non-empty text: text.slice(start, end) === sentence.text.
 */
export function segmentSentences(text: string): Sentence[] {
  const out: Sentence[] = [];
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

  for (const seg of segmenter.segment(text)) {
    // Further split each segment on line breaks.
    let offset = seg.index;
    for (const line of seg.segment.split(/(\r?\n)/)) {
      if (line !== "\n" && line !== "\r\n") pushTrimmed(text, offset, offset + line.length, out);
      offset += line.length;
    }
  }
  return out;
}

function pushTrimmed(text: string, start: number, end: number, out: Sentence[]) {
  while (start < end && /\s/.test(text[start]!)) start++;
  while (end > start && /\s/.test(text[end - 1]!)) end--;
  if (end <= start) return;
  out.push({ index: out.length, start, end, text: text.slice(start, end) });
}

/** Index of the sentence containing `pos`, or -1. */
export function sentenceAt(sentences: Sentence[], pos: number): number {
  for (const s of sentences) if (pos >= s.start && pos < s.end) return s.index;
  return -1;
}

/** Indices of sentences overlapping [start, end). */
export function sentencesOverlapping(sentences: Sentence[], start: number, end: number): number[] {
  const hits: number[] = [];
  for (const s of sentences) if (start < s.end && end > s.start) hits.push(s.index);
  return hits;
}

const GREETINGS = [
  "hi", "hii", "hiii", "hello", "hey", "dear", "greetings", "good morning", "good afternoon",
  "good evening", "thanks", "thank you", "thanks a lot", "thanks so much", "thanks in advance",
  "thank you so much", "thank you in advance", "many thanks", "regards", "best", "best regards",
  "best wishes", "kind regards", "warm regards", "cheers", "sincerely", "bye", "ok", "okay",
];
const ADDRESSEES = new Set(["there", "team", "all", "everyone", "again", "sir", "madam", "mam", "ma'am", "folks"]);

/**
 * Sentences that clearly carry no requirement (greetings, thanks, sign-offs).
 * Conservative: the whole sentence must be a greeting/sign-off, optionally
 * followed by at most two words that are a name (Capitalised) or an addressee
 * ("there", "team"). "Hi, I need a website" is NOT trivial.
 */
export function isTrivialSentence(text: string): boolean {
  const cleaned = text
    .replace(/[^\p{L}\p{N}\s',]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return true; // only punctuation / emoji
  const lower = cleaned.toLowerCase();
  // Longest greeting first so "thanks a lot" wins over "thanks".
  const greeting = [...GREETINGS]
    .sort((a, b) => b.length - a.length)
    .find((g) => lower === g || lower.startsWith(g + " ") || lower.startsWith(g + ","));
  if (!greeting) return false;
  const rest = cleaned
    .slice(greeting.length)
    .split(/[\s,]+/)
    .filter(Boolean);
  if (rest.length > 2) return false;
  return rest.every((w) => ADDRESSEES.has(w.toLowerCase()) || /^\p{Lu}[\p{L}'-]*$/u.test(w));
}
