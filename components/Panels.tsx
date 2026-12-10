"use client";
import { useMemo, useState } from "react";
import { Copy, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { decisionsFor, getDecision } from "@/core/catalogue/catalogue";
import { buildBrief, buildChecklist, fieldSource, fieldText, toChatText, toQuestionsOnly } from "@/core/brief";
import { readiness, withMissing } from "@/core/coverage";
import { rankQuestions, splitPack, checkQuestion, fillTemplateQuestions } from "@/core/questions";
import { REASON_LABELS, STATUSES, type Point, type Status } from "@/core/schemas";
import { useStore, type Draft } from "@/lib/store";
import { Button, SourceBadge, StatusChip, STATUS_META } from "./ui";

export type CopyFn = (text: string, what: string) => void;

function useDraftUpdate(id: string) {
  const update = useStore((s) => s.update);
  return (fn: (d: Draft) => Draft) => update(id, fn);
}

/** Recompute Missing items and template questions after a user edit. */
export function reconcile(d: Draft): Draft {
  const points = withMissing(d.type, d.points.filter((p) => p.status !== "missing"));
  const decisions = new Set(points.map((p) => p.decisionId));
  const questions = fillTemplateQuestions(points, d.questions.filter((q) => decisions.has(q.decisionId)), d.masked);
  return { ...d, points, questions };
}

const GROUP_NOTE: Record<Status, string> = {
  unclear: "Quoted, but the wording leaves a decision open",
  missing: "Not mentioned anywhere in the request",
  confirmed: "Stated plainly, quote checked against the request",
};

const CRIT_RANK = { critical: 0, high: 1, medium: 2 } as const;

/* ------------------------------ Review board ------------------------------ */

function ReadinessRing({ value }: { value: number }) {
  const r = 20;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative grid size-14 shrink-0 place-items-center" role="img" aria-label={`Readiness ${value} percent`}>
      <svg viewBox="0 0 48 48" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="24" cy="24" r={r} fill="none" stroke="var(--color-rule)" strokeWidth="4" />
        <circle cx="24" cy="24" r={r} fill="none" stroke="var(--color-cobalt)" strokeWidth="4" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <span className="text-sm font-bold tabular-nums">{value}%</span>
    </div>
  );
}

export function ReviewBoard({ draft, selected, onSelect, running }: { draft: Draft; selected: string | null; onSelect: (id: string | null) => void; running: boolean }) {
  const set = useDraftUpdate(draft.id);
  const qNo = useMemo(() => new Map(rankQuestions(draft.questions, draft.type).map((q, i) => [q.decisionId, i + 1])), [draft.questions, draft.type]);
  const counts = { confirmed: 0, unclear: 0, missing: 0 } as Record<Status, number>;
  for (const p of draft.points) counts[p.status]++;
  const total = draft.points.length;
  const [adding, setAdding] = useState(false);

  if (total === 0) {
    return (
      <div className="sheet rounded-md px-6 py-10 text-center">
        {running ? (
          <>
            <div className="mx-auto max-w-xs space-y-2" aria-hidden>
              {[90, 70, 80].map((w, i) => (
                <div key={i} className="pulse-dot mx-auto h-3 rounded-full bg-paper" style={{ width: `${w}%`, animationDelay: `${i * 160}ms` }} />
              ))}
            </div>
            <p className="mt-5 font-medium">The agent is reading the request.</p>
            <p className="mt-1 text-sm text-ink-3">Points appear here as each quote is verified.</p>
          </>
        ) : (
          <p className="text-ink-2">No points yet. Re-run the review to try again.</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="sheet flex flex-wrap items-center gap-5 rounded-md px-5 py-4">
        <ReadinessRing value={readiness(draft.points)} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Brief readiness</p>
          <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-paper" aria-hidden>
            {(["confirmed", "unclear", "missing"] as Status[]).map((s) => (
              <span key={s} className={`${STATUS_META[s].bar} h-full transition-[width] duration-700`} style={{ width: `${(counts[s] / total) * 100}%` }} />
            ))}
          </div>
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-3">
            <span><strong className="text-ink tabular-nums">{counts.confirmed}</strong> confirmed</span>
            <span><strong className="text-ink tabular-nums">{counts.unclear}</strong> unclear</span>
            <span><strong className="text-ink tabular-nums">{counts.missing}</strong> missing</span>
          </p>
        </div>
        <Button onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          <Plus className="size-4" aria-hidden /> Add a point
        </Button>
      </div>
      {adding && <AddPoint draft={draft} onClose={() => setAdding(false)} />}
      {(["unclear", "missing", "confirmed"] as Status[]).map((status) => {
        const list = draft.points.filter((p) => p.status === status).sort((a, b) => CRIT_RANK[getDecision(a.decisionId)?.criticality ?? "medium"] - CRIT_RANK[getDecision(b.decisionId)?.criticality ?? "medium"]);
        if (list.length === 0) return null;
        return (
          <section key={status} aria-label={`${STATUS_META[status].label} points`}>
            <h3 className="mb-2.5 flex items-center gap-2.5">
              <StatusChip status={status} />
              <span className="text-sm text-ink-3">{GROUP_NOTE[status]}</span>
            </h3>
            <ul className="space-y-2">
              {list.map((p) => (
                <PointCard
                  key={p.id}
                  p={p}
                  q={qNo.get(p.decisionId) ?? null}
                  selected={selected === p.id}
                  onSelect={onSelect}
                  onChange={(fn) => set((d) => reconcile({ ...d, points: d.points.map((x) => (x.id === p.id ? fn(x) : x)) }))}
                  onDelete={() => set((d) => reconcile({ ...d, points: d.points.filter((x) => x.id !== p.id) }))}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function PointCard({ p, q, selected, onSelect, onChange, onDelete }: { p: Point; q: number | null; selected: boolean; onSelect: (id: string | null) => void; onChange: (fn: (p: Point) => Point) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [claim, setClaim] = useState(p.claim);
  const d = getDecision(p.decisionId);
  const locatable = p.spans.length > 0 && p.source !== "reply" && !p.edited;
  return (
    <li id={`point-${p.id}`} className={`arrive group relative overflow-hidden rounded-xl bg-sheet pl-4 pr-3 py-3 transition-shadow ${selected ? "shadow-[0_0_0_2px_var(--color-cobalt)]" : "shadow-[0_0_0_1px_var(--color-rule)] hover:shadow-[0_0_0_1px_var(--color-ink-3)]"}`}>
      <span className={`absolute inset-y-0 left-0 w-1 ${STATUS_META[p.status].bar}`} aria-hidden />
      {editing ? (
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onChange((x) => ({ ...x, claim: claim.trim() || x.claim, edited: true, source: "user" }));
            setEditing(false);
          }}
        >
          <label className="sr-only" htmlFor={`claim-${p.id}`}>Edit point</label>
          <input id={`claim-${p.id}`} autoFocus value={claim} onChange={(e) => setClaim(e.target.value)} maxLength={300} className="min-w-48 flex-1 rounded-lg bg-paper px-2.5 py-1.5 text-sm ring-1 ring-rule focus:outline-none focus:ring-2 focus:ring-cobalt" />
          <Button type="submit" variant="primary">Save</Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </form>
      ) : (
        <button type="button" onClick={() => locatable && onSelect(selected ? null : p.id)} className={`block w-full text-left ${locatable ? "cursor-pointer" : "cursor-default"}`} aria-pressed={locatable ? selected : undefined} aria-disabled={!locatable}>
          <span className="block font-semibold leading-snug text-ink">{p.claim}</span>
          {p.quote ? (
            <span className="mt-1 block font-serif text-[15.5px] italic leading-snug text-ink-2">“{p.quote}”</span>
          ) : (
            <span className="mt-1 block text-sm text-ink-3">{p.source === "user" ? "Added by you, not client evidence" : "Not mentioned in the request"}</span>
          )}
        </button>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-3">
        <span className="rounded-md bg-paper px-1.5 py-0.5 text-ink-2">{d?.label ?? p.decisionId}</span>
        {p.reason && p.status === "unclear" && <span className="rounded-md bg-hl-yellow/40 px-1.5 py-0.5 text-amber-950">{REASON_LABELS[p.reason]}</span>}
        {q && p.status !== "confirmed" && <span className="rounded-md bg-cobalt-wash px-1.5 py-0.5 font-medium text-cobalt-deep">Question {q}</span>}
        {(p.edited || p.source !== "request") && <SourceBadge source={p.edited ? "user" : p.source} />}
        {p.origin === "rules" && p.status !== "missing" && <span className="rounded-md bg-paper px-1.5 py-0.5">Rule engine</span>}
        {p.challenge && (
          <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 ${p.challenge.verdict === "stated" ? "bg-hl-mint/40 text-emerald-900" : "bg-hl-yellow/40 text-amber-950"}`} title={p.challenge.reason}>
            <ShieldCheck className="size-3" aria-hidden /> {p.challenge.verdict === "stated" ? "Skeptic agreed" : "Skeptic: inferred"}
          </span>
        )}
        {p.status !== "missing" && (
          <span className="ml-auto flex items-center gap-0.5 opacity-70 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
            <label className="sr-only" htmlFor={`status-${p.id}`}>Status</label>
            <select id={`status-${p.id}`} value={p.status} onChange={(e) => onChange((x) => ({ ...x, status: e.target.value as Status, reason: e.target.value === "unclear" ? (x.reason ?? "VAGUE") : null, edited: true, source: "user" }))} className="rounded-md bg-transparent px-1 py-0.5 text-xs text-ink-2 hover:bg-paper">
              {STATUSES.filter((s) => s !== "missing").map((s) => (
                <option key={s} value={s}>{STATUS_META[s].label}</option>
              ))}
            </select>
            <button type="button" aria-label="Edit point" className="rounded-md p-1 text-ink-3 hover:bg-paper hover:text-ink" onClick={() => { setClaim(p.claim); setEditing(true); }}>
              <Pencil className="size-3.5" aria-hidden />
            </button>
            <button type="button" aria-label="Delete point" className="rounded-md p-1 text-ink-3 hover:bg-pencil-wash hover:text-pencil" onClick={onDelete}>
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          </span>
        )}
      </div>
      {p.note && p.status !== "missing" && <p className="mt-1.5 text-xs leading-relaxed text-ink-3">{p.note}</p>}
    </li>
  );
}

function AddPoint({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const set = useDraftUpdate(draft.id);
  const options = decisionsFor(draft.type);
  const [decisionId, setDecisionId] = useState(options[0]!.id);
  const [claim, setClaim] = useState("");
  return (
    <form
      className="arrive flex flex-wrap items-end gap-3 rounded-xl bg-violet-50/70 p-4 ring-1 ring-violet-200"
      onSubmit={(e) => {
        e.preventDefault();
        if (!claim.trim()) return;
        const p: Point = { id: `u${Date.now()}`, decisionId, status: "confirmed", claim: claim.trim().slice(0, 300), quote: null, spans: [], reason: null, note: null, source: "user", origin: "user", challenge: null, edited: true };
        set((d) => reconcile({ ...d, points: [...d.points, p] }));
        onClose();
      }}
    >
      <label className="text-sm">
        <span className="mb-1 block text-xs text-ink-2">Decision</span>
        <select value={decisionId} onChange={(e) => setDecisionId(e.target.value)} className="rounded-lg bg-sheet px-2.5 py-1.5 ring-1 ring-rule">
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.label}</option>
          ))}
        </select>
      </label>
      <label className="min-w-48 flex-1 text-sm">
        <span className="mb-1 block text-xs text-ink-2">What you know (labelled “Added by you”)</span>
        <input value={claim} autoFocus onChange={(e) => setClaim(e.target.value)} maxLength={300} className="w-full rounded-lg bg-sheet px-2.5 py-1.5 ring-1 ring-rule focus:outline-none focus:ring-2 focus:ring-cobalt" />
      </label>
      <Button type="submit" variant="primary">Add point</Button>
      <Button variant="ghost" onClick={onClose}>Cancel</Button>
    </form>
  );
}

/* ------------------------------ Brief ------------------------------ */

export function BriefView({ draft }: { draft: Draft }) {
  const set = useDraftUpdate(draft.id);
  const sections = buildBrief(draft.type, draft.points, draft.questions, draft.overrides);
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");
  return (
    <article className="sheet rounded-md px-6 py-6 sm:px-8 print:px-0 print:py-0">
      <header className="mb-6 border-b border-rule pb-4">
        <h2 className="text-2xl font-bold tracking-[-0.02em]">Project brief</h2>
        <p className="mt-1 text-sm text-ink-3">Built from the review. Only confirmed details are written as facts; everything else reads “To be confirmed”. Select any field to edit it.</p>
      </header>
      <div className="space-y-7">
        {sections.map((s, si) =>
          s.fields.length === 0 ? null : (
            <section key={s.id} className="break-inside-avoid">
              <h3 className="mb-2 flex items-baseline gap-2.5 text-[15px] font-semibold">
                <span className="font-serif text-lg italic text-cobalt tabular-nums">{si + 1}</span>
                {s.title}
              </h3>
              <dl className="divide-y divide-rule/70">
                {s.fields.map((f) => {
                  const key = `${s.id}:${f.decisionId}`;
                  const src = fieldSource(f);
                  const text = fieldText(f);
                  return (
                    <div key={key} className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[12rem_minmax(0,1fr)] sm:gap-4">
                      <dt className="text-sm text-ink-3">{f.label}</dt>
                      <dd className="text-[15px] text-ink">
                        {editing === key ? (
                          <div className="arrive flex flex-col gap-2">
                            <label className="sr-only" htmlFor={`f-${key}`}>{f.label}</label>
                            <textarea id={`f-${key}`} autoFocus value={value} onChange={(e) => setValue(e.target.value)} rows={2} maxLength={600} className="w-full rounded-lg bg-paper px-3 py-2 ring-1 ring-rule focus:outline-none focus:ring-2 focus:ring-cobalt" />
                            <div className="flex flex-wrap gap-2">
                              <Button variant="primary" onClick={() => { set((d) => ({ ...d, overrides: { ...d.overrides, [f.decisionId]: { value: value.trim(), source: "user" } } })); setEditing(null); }}>Save</Button>
                              {f.override && (
                                <Button onClick={() => { set((d) => { const o = { ...d.overrides }; delete o[f.decisionId]; return { ...d, overrides: o }; }); setEditing(null); }}>
                                  Use the review’s text
                                </Button>
                              )}
                              <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                            </div>
                          </div>
                        ) : (
                          <button type="button" className="group/f -mx-2 flex w-[calc(100%+1rem)] items-start gap-2 rounded-lg px-2 py-0.5 text-left hover:bg-paper" onClick={() => { setValue(text); setEditing(key); }}>
                            <span className={f.open && !f.override ? "text-amber-900" : ""}>{text}</span>
                            {src && s.id !== "open" && <span className="mt-0.5 shrink-0"><SourceBadge source={src} /></span>}
                            <Pencil className="ml-auto mt-1 size-3.5 shrink-0 text-ink-3 opacity-0 group-hover/f:opacity-100 print:hidden" aria-hidden />
                          </button>
                        )}
                      </dd>
                    </div>
                  );
                })}
              </dl>
            </section>
          ),
        )}
      </div>
    </article>
  );
}

/* ------------------------------ Checklist ------------------------------ */

export function ChecklistView({ draft }: { draft: Draft }) {
  const set = useDraftUpdate(draft.id);
  const items = buildChecklist(draft.type, draft.points, draft.questions);
  if (items.length === 0) return <div className="sheet rounded-md px-6 py-10 text-center text-ink-2">No deliverables found yet. Add one from the Review tab.</div>;
  const done = items.filter((c) => draft.checked[c.id]).length;
  return (
    <div className="sheet rounded-md px-5 py-5">
      <p className="mb-3 text-sm text-ink-3">
        <strong className="text-ink tabular-nums">{done}</strong> of {items.length} ticked. Unconfirmed items can’t be ticked until the client answers.
      </p>
      <ul className="space-y-1">
        {items.map((c) => (
          <li key={c.id}>
            <label htmlFor={`c-${c.id}`} className={`flex items-start gap-3 rounded-lg px-2 py-2 text-[15px] ${c.confirmed ? "cursor-pointer hover:bg-paper" : "cursor-not-allowed"}`}>
              <input id={`c-${c.id}`} type="checkbox" className="mt-0.5 size-[18px] shrink-0 accent-cobalt" checked={!!draft.checked[c.id]} onChange={(e) => set((d) => ({ ...d, checked: { ...d.checked, [c.id]: e.target.checked } }))} disabled={!c.confirmed} />
              <span className={`${c.confirmed ? "text-ink" : "text-amber-900"} ${draft.checked[c.id] ? "text-ink-3 line-through" : ""}`}>
                {c.text}
                {c.questionNo ? <span className="ml-1.5 rounded-md bg-cobalt-wash px-1.5 py-0.5 text-xs font-medium text-cobalt-deep no-underline">Question {c.questionNo}</span> : null}
              </span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ------------------------------ Questions ------------------------------ */

export function QuestionsView({ draft, copy }: { draft: Draft; copy: CopyFn }) {
  const set = useDraftUpdate(draft.id);
  const ranked = rankQuestions(draft.questions, draft.type);
  const { pack, more } = splitPack(ranked);
  const [error, setError] = useState<string | null>(null);
  if (ranked.length === 0) return <div className="sheet rounded-md px-6 py-10 text-center text-ink-2">No open questions. Every decision is confirmed.</div>;
  const row = (q: (typeof ranked)[number], i: number) => (
    <li key={q.id} className="group flex items-start gap-3 rounded-xl px-2 py-2.5 hover:bg-paper">
      <span className="w-6 shrink-0 pt-0.5 text-right font-serif text-lg italic leading-none text-cobalt tabular-nums">{i + 1}</span>
      <div className="min-w-0 flex-1">
        <label className="sr-only" htmlFor={`q-${q.id}`}>Question {i + 1}</label>
        <textarea
          id={`q-${q.id}`}
          defaultValue={q.text}
          rows={2}
          maxLength={400}
          className="field-sizing-content w-full resize-none rounded-md bg-transparent px-1 text-[15px] leading-snug text-ink focus:bg-sheet focus:outline-none focus:ring-2 focus:ring-cobalt"
          onBlur={(e) => {
            const text = e.target.value.trim();
            if (text === q.text) return;
            const c = checkQuestion(text, draft.masked);
            setError(c.ok ? null : `Question ${i + 1}: ${c.message} Saved anyway, since it’s your wording.`);
            set((d) => ({ ...d, questions: d.questions.map((x) => (x.id === q.id ? { ...x, text, origin: "user" } : x)) }));
          }}
        />
        <span className="mt-0.5 flex items-center gap-1.5 px-1 text-xs text-ink-3">
          <span className={`size-1.5 rounded-full ${q.criticality === "critical" ? "bg-pencil" : q.criticality === "high" ? "bg-amber-500" : "bg-ink-3/50"}`} aria-hidden />
          {q.criticality === "critical" ? "Critical" : q.criticality === "high" ? "High impact" : "Medium impact"}, {getDecision(q.decisionId)?.label}
        </span>
      </div>
      <button type="button" aria-label={`Remove question ${i + 1}`} className="rounded-md p-1 text-ink-3 opacity-60 hover:bg-sheet hover:text-pencil group-hover:opacity-100" onClick={() => set((d) => ({ ...d, questions: d.questions.filter((x) => x.id !== q.id) }))}>
        <X className="size-4" aria-hidden />
      </button>
    </li>
  );
  return (
    <div className="sheet rounded-md px-4 py-5 sm:px-5">
      <div className="mb-4 flex flex-wrap items-start gap-3 px-2">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">Questions for the client</h2>
          <p className="mt-0.5 text-sm text-ink-3">Ranked by impact on scope, cost and timeline. The top {pack.length} go in the message. Edit any wording.</p>
        </div>
        <Button variant="primary" onClick={() => copy(toChatText(draft.questions, draft.type), "Message")}>
          <Copy className="size-4" aria-hidden /> Copy as a message
        </Button>
        {more.length > 0 && <Button onClick={() => copy(toQuestionsOnly(draft.questions, draft.type, true), "All questions")}>Copy all {ranked.length}</Button>}
      </div>
      {error && <p className="mx-2 mb-2 rounded-lg bg-hl-yellow/35 px-3 py-2 text-xs text-amber-950">{error}</p>}
      <ol className="space-y-0.5">{pack.map(row)}</ol>
      {more.length > 0 && (
        <details className="mt-3 border-t border-rule pt-3">
          <summary className="cursor-pointer px-2 text-sm font-medium text-ink-2 hover:text-ink">{more.length} more {more.length === 1 ? "question" : "questions"}</summary>
          <ol className="mt-2 space-y-0.5">{more.map((q, i) => row(q, pack.length + i))}</ol>
        </details>
      )}
    </div>
  );
}

/* ------------------------------ Agent trace ------------------------------ */

export function TraceView({ draft }: { draft: Draft }) {
  const items = draft.trace;
  const s = draft.run.stats;
  if (items.length === 0) return <div className="sheet rounded-md px-6 py-10 text-center text-ink-2">No agent trace for this review. Limited mode runs the rule engine only.</div>;
  return (
    <div className="sheet rounded-md px-5 py-5">
      {s && (
        <dl className="mb-5 grid grid-cols-3 gap-3 sm:grid-cols-6">
          {(
            [
              ["Tool rounds", s.rounds],
              ["Quotes verified", s.quotesVerified],
              ["Rejected", s.quotesRejected],
              ["Self-corrected", s.quotesFixed],
              ["Challenged", s.pointsChallenged],
              ["Demoted", s.pointsDemoted],
            ] as const
          ).map(([k, v]) => (
            <div key={k} className="rounded-lg bg-paper px-3 py-2">
              <dt className="text-[11px] text-ink-3">{k}</dt>
              <dd className="text-lg font-bold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      <ol className="relative space-y-1 border-l border-rule pl-4" aria-live="polite">
        {items.map((t) => {
          const bad = t.kind === "error" || t.verdict === "rejected" || t.verdict === "error";
          const warn = t.verdict === "demoted" || t.verdict === "open";
          const dot = bad ? "bg-pencil" : warn ? "bg-amber-500" : t.kind === "result" ? "bg-emerald-500" : t.kind === "call" ? "bg-cobalt" : "bg-ink-3";
          return (
            <li key={t.id} className="arrive relative text-sm leading-snug">
              <span className={`absolute -left-[21px] top-1.5 size-2 rounded-full ring-2 ring-sheet ${dot}`} aria-hidden />
              <span className="text-ink-2">
                {t.round !== undefined && <span className="mr-1.5 text-xs tabular-nums text-ink-3">R{t.round}</span>}
                {t.name && <span className="mr-1.5 font-semibold text-ink">{t.kind === "result" ? "Result of" : "Calls"} {t.name}</span>}
                {t.verdict && <span className={`mr-1.5 rounded px-1 text-xs font-medium ${bad ? "bg-pencil-wash text-pencil" : warn ? "bg-hl-yellow/40 text-amber-950" : "bg-hl-mint/40 text-emerald-900"}`}>{t.verdict}</span>}
                {t.text}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
