/**
 * Privacy Shield (I3): mask contact details in the browser before any text is
 * sent to the server or the model.
 *
 *   "Mail me at a@b.com" -> "Mail me at ⟦EMAIL_1⟧"
 *
 * The offset map converts positions in the masked text back to the original,
 * so highlights and quotes still point at the user's own text.
 *
 * Honest limit: names and street addresses are not detected reliably by rules,
 * so the UI reminds users to remove anything else that is sensitive.
 */

export type MaskKind = "EMAIL" | "PHONE" | "LINK";

export interface MaskEntry {
  kind: MaskKind;
  token: string;
  origStart: number;
  origEnd: number;
  maskStart: number;
  maskEnd: number;
}

export interface MaskResult {
  masked: string;
  entries: MaskEntry[];
  counts: Record<MaskKind, number>;
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const LINK_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+/gi;
// Bare domains such as "bakery.in" or "mysite.com/menu" (common TLDs only, to avoid false hits).
const DOMAIN_RE =
  /\b[a-z0-9][a-z0-9-]{0,62}\.(?:com|in|net|org|io|co|co\.in|org\.in|app|dev|shop|store|site|online|info|biz|me|us|uk|ai)\b(?:\/[^\s<>"'`]*)?/gi;
// Candidate phone numbers: optional +, digits with spaces, dots, dashes or parentheses.
const PHONE_RE = /(?<![\w+])\+?\(?\d[\d\s().-]{6,}\d(?!\w)/g;
const DATE_LIKE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/;
const TOKEN_OPEN = "⟦";
const TOKEN_CLOSE = "⟧";

interface Hit {
  kind: MaskKind;
  start: number;
  end: number;
}

function trimTrailingPunctuation(text: string, start: number, end: number): number {
  while (end > start && /[.,;:!?)\]}'"]/.test(text[end - 1]!)) end--;
  return end;
}

function collect(text: string): Hit[] {
  const hits: Hit[] = [];
  const add = (kind: MaskKind, start: number, end: number) => {
    if (end <= start) return;
    if (hits.some((h) => start < h.end && end > h.start)) return; // first pattern wins on overlap
    hits.push({ kind, start, end });
  };

  for (const m of text.matchAll(EMAIL_RE)) add("EMAIL", m.index, m.index + m[0].length);
  for (const m of text.matchAll(LINK_RE)) add("LINK", m.index, trimTrailingPunctuation(text, m.index, m.index + m[0].length));
  for (const m of text.matchAll(DOMAIN_RE)) add("LINK", m.index, trimTrailingPunctuation(text, m.index, m.index + m[0].length));
  for (const m of text.matchAll(PHONE_RE)) {
    const raw = m[0];
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) continue;
    if (DATE_LIKE.test(raw.trim())) continue;
    // Skip money amounts such as "₹ 1 50 000" or "$12 000 000".
    const before = text.slice(Math.max(0, m.index - 4), m.index);
    if (/(₹|\$|€|£|rs\.?|inr|usd)\s*$/i.test(before)) continue;
    const start = m.index;
    // Keep a closing ")" that belongs to the number, e.g. "(020) 2345 6789".
    let end = m.index + raw.length;
    while (end > start && /[\s.-]/.test(text[end - 1]!)) end--;
    add("PHONE", start, end);
  }
  return hits.sort((a, b) => a.start - b.start);
}

export function maskText(text: string): MaskResult {
  const hits = collect(text);
  const counters: Record<MaskKind, number> = { EMAIL: 0, PHONE: 0, LINK: 0 };
  const entries: MaskEntry[] = [];
  let masked = "";
  let cursor = 0;

  for (const h of hits) {
    masked += text.slice(cursor, h.start);
    counters[h.kind] += 1;
    const token = `${TOKEN_OPEN}${h.kind}_${counters[h.kind]}${TOKEN_CLOSE}`;
    entries.push({
      kind: h.kind,
      token,
      origStart: h.start,
      origEnd: h.end,
      maskStart: masked.length,
      maskEnd: masked.length + token.length,
    });
    masked += token;
    cursor = h.end;
  }
  masked += text.slice(cursor);
  return { masked, entries, counts: counters };
}

/**
 * Map a position in the masked text to the original text.
 * `edge` decides what happens inside a token: "start" snaps to the start of the
 * original value, "end" to its end, so a span covering a token covers the
 * whole original value.
 */
export function maskedToOriginal(pos: number, entries: MaskEntry[], edge: "start" | "end"): number {
  let delta = 0;
  for (const e of entries) {
    if (pos <= e.maskStart) break; // at or before the token: plain shift
    if (pos < e.maskEnd) return edge === "start" ? e.origStart : e.origEnd; // inside: snap
    delta += e.origEnd - e.origStart - (e.maskEnd - e.maskStart);
  }
  return pos + delta;
}

export function maskedRangeToOriginal(
  start: number,
  end: number,
  entries: MaskEntry[],
): { start: number; end: number } {
  return { start: maskedToOriginal(start, entries, "start"), end: maskedToOriginal(end, entries, "end") };
}

/** True when the text contains a mask token (used to keep tokens out of client questions). */
export function containsMaskToken(text: string): boolean {
  return /⟦(EMAIL|PHONE|LINK)_\d+⟧/.test(text);
}
