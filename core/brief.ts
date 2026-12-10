/**
 * Brief templates: the 10-section brief, the deliverables checklist and the
 * exports are assembled by code from the review points — no free text from
 * the AI goes into the brief. Only Confirmed points are written as facts;
 * everything else reads "To be confirmed".
 */
import { BRIEF_SECTIONS, decisionsFor, getDecision, type BriefSectionId } from "./catalogue/catalogue";
import { rankQuestions, splitPack } from "./questions";
import { SOURCE_LABELS, type Point, type ProjectType, type Question, type Source } from "./schemas";

export const TBC = "To be confirmed";

export interface BriefField {
  decisionId: string;
  label: string;
  /** Confirmed values (one per confirmed point), or empty. */
  values: { text: string; source: Source; pointId: string }[];
  /** Non-empty when the field is still open. */
  open: { clientSaid: string | null; questionNo: number | null } | null;
  override: { value: string; source: Source } | null;
}

export interface BriefSection {
  id: BriefSectionId;
  title: string;
  fields: BriefField[];
}

export interface BriefOverride {
  value: string;
  source: Source;
}

/** Question numbers as shown in the ranked pack (1-based), by decision. */
export function questionNumbers(questions: Question[], type: ProjectType): Map<string, number> {
  const ranked = rankQuestions(questions, type);
  return new Map(ranked.map((q, i) => [q.decisionId, i + 1]));
}

export function buildBrief(
  type: ProjectType,
  points: Point[],
  questions: Question[],
  overrides: Record<string, BriefOverride> = {},
): BriefSection[] {
  const qNo = questionNumbers(questions, type);
  const decisionIds = new Set(decisionsFor(type).map((d) => d.id));
  // Points may reference decisions outside the type's packs (e.g. after a type change); keep them.
  for (const p of points) decisionIds.add(p.decisionId);

  const fields = new Map<BriefSectionId, BriefField[]>();
  for (const id of decisionIds) {
    const d = getDecision(id);
    if (!d) continue;
    const mine = points.filter((p) => p.decisionId === id);
    const confirmed = mine.filter((p) => p.status === "confirmed");
    const unclear = mine.find((p) => p.status === "unclear");
    const isOpen = confirmed.length === 0 || unclear !== undefined;
    const field: BriefField = {
      decisionId: id,
      label: d.label,
      values: confirmed.map((p) => ({ text: p.claim, source: p.edited ? "user" : p.source, pointId: p.id })),
      open: isOpen ? { clientSaid: unclear?.quote ?? null, questionNo: qNo.get(id) ?? null } : null,
      override: overrides[id] ?? null,
    };
    const list = fields.get(d.section) ?? [];
    list.push(field);
    fields.set(d.section, list);
  }

  const sections: BriefSection[] = BRIEF_SECTIONS.filter((s) => s.id !== "open").map((s) => ({
    id: s.id,
    title: s.title,
    fields: fields.get(s.id) ?? [],
  }));
  const openFields = sections.flatMap((s) => s.fields).filter((f) => f.open && !f.override);
  sections.push({ id: "open", title: "Open items", fields: openFields });
  return sections;
}

export function fieldText(f: BriefField): string {
  if (f.override) return f.override.value;
  const parts = f.values.map((v) => v.text);
  if (f.open) {
    let tbc = TBC;
    if (f.open.clientSaid) tbc += ` — client said “${f.open.clientSaid}”`;
    if (f.open.questionNo) tbc += ` (Q${f.open.questionNo})`;
    parts.push(parts.length ? `${f.label.split(" ")[0]}: ${tbc}` : tbc);
  }
  return parts.join("; ");
}

export function fieldSource(f: BriefField): Source | null {
  if (f.override) return f.override.source;
  return f.values[0]?.source ?? null;
}

export interface ChecklistItem {
  id: string;
  text: string;
  confirmed: boolean;
  questionNo: number | null;
}

const CHECKLIST_DECISIONS = new Set(["deliverables", "pages", "features", "integrations", "content", "platforms", "formats", "quantity", "channels", "store", "accounts", "backend", "cms", "hosting"]);

/** Deliverables checklist: confirmed items to build, plus open items that must be settled first. */
export function buildChecklist(type: ProjectType, points: Point[], questions: Question[]): ChecklistItem[] {
  const qNo = questionNumbers(questions, type);
  const items: ChecklistItem[] = [];
  for (const p of points) {
    if (!CHECKLIST_DECISIONS.has(p.decisionId)) continue;
    if (p.status === "confirmed") items.push({ id: p.id, text: p.claim, confirmed: true, questionNo: null });
    else items.push({ id: p.id, text: `${p.status === "missing" ? getDecision(p.decisionId)?.label ?? p.claim : p.claim} — ${TBC}`, confirmed: false, questionNo: qNo.get(p.decisionId) ?? null });
  }
  return items.sort((a, b) => Number(b.confirmed) - Number(a.confirmed));
}

/* ------------------------------ Exports ------------------------------ */

export interface ExportInput {
  title: string;
  original: string;
  type: ProjectType;
  points: Point[];
  questions: Question[];
  overrides: Record<string, BriefOverride>;
}

function quoteBlock(text: string): string {
  return text
    .split(/\r?\n/)
    .map((l) => `> ${l}`)
    .join("\n");
}

export function toMarkdown(input: ExportInput): string {
  const brief = buildBrief(input.type, input.points, input.questions, input.overrides);
  const ranked = rankQuestions(input.questions, input.type);
  const { pack, more } = splitPack(ranked);
  const out: string[] = [`# Project brief — ${input.title}`, "", "_Draft prepared with BriefReady. Only confirmed details are stated as facts; everything else is marked “To be confirmed”._", "", "## Original request", "", quoteBlock(input.original), ""];
  for (const s of brief) {
    if (s.fields.length === 0) continue;
    out.push(`## ${s.title}`, "");
    for (const f of s.fields) {
      const src = fieldSource(f);
      out.push(`- **${f.label}:** ${fieldText(f)}${src && s.id !== "open" ? ` _(source: ${SOURCE_LABELS[src]})_` : ""}`);
    }
    out.push("");
  }
  out.push("## Deliverables checklist", "");
  for (const c of buildChecklist(input.type, input.points, input.questions)) out.push(`- [${c.confirmed ? "x" : " "}] ${c.text}${c.questionNo ? ` (Q${c.questionNo})` : ""}`);
  out.push("", "## Questions for the client", "");
  pack.forEach((q, i) => out.push(`${i + 1}. ${q.text}`));
  if (more.length) {
    out.push("", "### More questions", "");
    more.forEach((q, i) => out.push(`${pack.length + i + 1}. ${q.text}`));
  }
  return out.join("\n").trim() + "\n";
}

/** Chat-ready message to the client: a short intro plus the ranked question pack. */
export function toChatText(questions: Question[], type: ProjectType): string {
  const { pack } = splitPack(rankQuestions(questions, type));
  if (pack.length === 0) return "";
  return ["Hi! Thanks for the details. Before I share a quote and timeline, could you help me with a few questions?", "", ...pack.map((q, i) => `${i + 1}. ${q.text}`), "", "Thank you!"].join("\n");
}

export function toQuestionsOnly(questions: Question[], type: ProjectType, includeMore = false): string {
  const ranked = rankQuestions(questions, type);
  const list = includeMore ? ranked : splitPack(ranked).pack;
  return list.map((q, i) => `${i + 1}. ${q.text}`).join("\n");
}
