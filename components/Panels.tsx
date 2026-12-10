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

/* ------------------------------ Review board ------------------------------ */

export function ReviewBoard({ draft, selected, onSelect }: { draft: Draft; selected: string | null; onSelect: (id: string | null) => void }) {
  const set = useDraftUpdate(draft.id);
  const qNo = useMemo(() => new Map(rankQuestions(draft.questions, draft.type).map((q, i) => [q.decisionId, i + 1])), [draft.questions, draft.type]);
  const counts = { confirmed: 0, unclear: 0, missing: 0 } as Record<Status, number>;
  for (const p of draft.points) counts[p.status]++;
  const [adding, setAdding] = useState(false);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold text-slate-900">
          {counts.confirmed} ✓ · {counts.unclear} ? · {counts.missing} !
        </span>
        <span className="text-slate-600">
          readiness <strong className="text-slate-900">{readiness(draft.points)}%</strong>
        </span>
        <Button className="ml-auto" onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden /> Add point
        </Button>
      </div>
      {adding && <AddPoint draft={draft} onClose={() => setAdding(false)} />}
      {(["unclear", "missing", "confirmed"] as Status[]).map((status) => {
        const list = draft.points.filter((p) => p.status === status).sort((a, b) => (getDecision(b.decisionId)?.criticality === "critical" ? 1 : 0) - (getDecision(a.decisionId)?.criticality === "critical" ? 1 : 0));
        if (list.length === 0) return null;
        return (
          <section key={status} aria-label={`${STATUS_META[status].label} points`}>
            <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <StatusChip status={status} /> {list.length}
            </h3>
            <ul className="space-y-2">
              {list.map((p) => (
                <PointCard key={p.id} p={p} q={qNo.get(p.decisionId) ?? null} selected={selected === p.id} onSelect={onSelect} onChange={(fn) => set((d) => reconcile({ ...d, points: d.points.map((x) => (x.id === p.id ? fn(x) : x)) }))} onDelete={() => set((d) => reconcile({ ...d, points: d.points.filter((x) => x.id !== p.id) }))} />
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
  return (
    <li id={`point-${p.id}`} className={`rounded-xl border bg-white p-3 shadow-sm transition ${selected ? "border-indigo-500 ring-2 ring-indigo-200" : "border-slate-200"}`}>
      <div className="flex items-start gap-2">
        <button type="button" onClick={() => onSelect(selected ? null : p.id)} className="flex-1 text-left focus-visible:outline-2 focus-visible:outline-indigo-600" aria-pressed={selected} disabled={p.spans.length === 0 || p.source === "reply"} title={p.spans.length ? "Show in the original request" : undefined}>
          {editing ? null : <p className="font-medium text-slate-900">{p.claim}</p>}
          {p.quote ? (
            <p className="mt-1 text-sm text-slate-700">
              <span className="text-slate-400">“</span>
              {p.quote}
              <span className="text-slate-400">”</span>
            </p>
          ) : (
            <p className="mt-1 text-sm italic text-slate-500">Not mentioned in request</p>
          )}
        </button>
        <StatusChip status={p.status} compact />
      </div>
      {editing && (
        <div className="mt-2 flex gap-2">
          <label className="sr-only" htmlFor={`claim-${p.id}`}>Edit claim</label>
          <input id={`claim-${p.id}`} value={claim} onChange={(e) => setClaim(e.target.value)} maxLength={300} className="flex-1 rounded-md border border-slate-300 px-2 py-1 text-sm" />
          <Button variant="primary" onClick={() => { onChange((x) => ({ ...x, claim: claim.trim() || x.claim, edited: true, source: "user" })); setEditing(false); }}>Save</Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
        <span className="rounded bg-slate-100 px-1.5 py-0.5">{d?.label ?? p.decisionId}</span>
        {p.reason && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-900">{p.reason} · {REASON_LABELS[p.reason]}</span>}
        {q && p.status !== "confirmed" && <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-800">Q{q}</span>}
        <SourceBadge source={p.edited ? "user" : p.source} />
        {p.origin === "rules" && p.status !== "missing" && <span className="rounded bg-slate-100 px-1.5 py-0.5">rules</span>}
        {p.challenge && (
          <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 ${p.challenge.verdict === "stated" ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-900"}`} title={p.challenge.reason}>
            <ShieldCheck className="size-3" aria-hidden /> skeptic: {p.challenge.verdict}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          <label className="sr-only" htmlFor={`status-${p.id}`}>Change status</label>
          <select id={`status-${p.id}`} value={p.status} onChange={(e) => onChange((x) => ({ ...x, status: e.target.value as Status, reason: e.target.value === "unclear" ? x.reason ?? "VAGUE" : null, edited: true, source: "user" }))} className="rounded border border-slate-300 bg-white px-1 py-0.5 text-xs" disabled={p.status === "missing"}>
            {STATUSES.filter((s) => s !== "missing" || p.status === "missing").map((s) => (
              <option key={s} value={s}>{STATUS_META[s].label}</option>
            ))}
          </select>
          {p.status !== "missing" && (
            <button type="button" aria-label="Edit point" className="rounded p-1 hover:bg-slate-100" onClick={() => { setClaim(p.claim); setEditing(true); }}>
              <Pencil className="size-3.5" aria-hidden />
            </button>
          )}
          {p.status !== "missing" && (
            <button type="button" aria-label="Delete point" className="rounded p-1 text-rose-700 hover:bg-rose-50" onClick={onDelete}>
              <Trash2 className="size-3.5" aria-hidden />
            </button>
          )}
        </span>
      </div>
      {p.note && p.status !== "missing" && <p className="mt-1 text-xs text-slate-500">{p.note}</p>}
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
      className="flex flex-wrap items-end gap-2 rounded-xl border border-violet-200 bg-violet-50/50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!claim.trim()) return;
        const p: Point = { id: `u${Date.now()}`, decisionId, status: "confirmed", claim: claim.trim().slice(0, 300), quote: null, spans: [], reason: null, note: "Added by you — not client evidence.", source: "user", origin: "user", challenge: null, edited: true };
        set((d) => reconcile({ ...d, points: [...d.points, p] }));
        onClose();
      }}
    >
      <label className="text-sm">
        <span className="block text-xs text-slate-600">Decision</span>
        <select value={decisionId} onChange={(e) => setDecisionId(e.target.value)} className="rounded-md border border-slate-300 bg-white px-2 py-1">
          {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </label>
      <label className="min-w-48 flex-1 text-sm">
        <span className="block text-xs text-slate-600">Your point (recorded as “Added by you”)</span>
        <input value={claim} onChange={(e) => setClaim(e.target.value)} maxLength={300} className="w-full rounded-md border border-slate-300 bg-white px-2 py-1" />
      </label>
      <Button type="submit" variant="primary">Add</Button>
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
    <div className="space-y-5 print:space-y-3">
      <p className="text-xs text-slate-500">Assembled by code from the review — only confirmed details are written as facts. Click a field to edit it; your edits are labelled “Added by you”.</p>
      {sections.map((s) =>
        s.fields.length === 0 ? null : (
          <section key={s.id} className="break-inside-avoid">
            <h3 className="mb-1.5 text-sm font-semibold uppercase tracking-wide text-slate-500">{s.title}</h3>
            <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {s.fields.map((f) => {
                const key = `${s.id}:${f.decisionId}`;
                const src = fieldSource(f);
                const text = fieldText(f);
                return (
                  <div key={key} className="grid grid-cols-1 gap-1 px-3 py-2 sm:grid-cols-[13rem_1fr]">
                    <dt className="text-sm font-medium text-slate-700">{f.label}</dt>
                    <dd className="text-sm text-slate-900">
                      {editing === key ? (
                        <div className="flex flex-col gap-2">
                          <label className="sr-only" htmlFor={`f-${key}`}>{f.label}</label>
                          <textarea id={`f-${key}`} value={value} onChange={(e) => setValue(e.target.value)} rows={2} maxLength={600} className="w-full rounded-md border border-slate-300 px-2 py-1" />
                          <div className="flex gap-2">
                            <Button variant="primary" onClick={() => { set((d) => ({ ...d, overrides: { ...d.overrides, [f.decisionId]: { value: value.trim(), source: "user" } } })); setEditing(null); }}>Save</Button>
                            {f.override && <Button onClick={() => { set((d) => { const o = { ...d.overrides }; delete o[f.decisionId]; return { ...d, overrides: o }; }); setEditing(null); }}>Revert to review</Button>}
                            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                          </div>
                        </div>
                      ) : (
                        <button type="button" className="group flex w-full items-start gap-2 text-left" onClick={() => { setValue(text); setEditing(key); }}>
                          <span className={f.open && !f.override ? "text-amber-900" : ""}>{text}</span>
                          {src && s.id !== "open" && <SourceBadge source={src} />}
                          <Pencil className="ml-auto size-3.5 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100 print:hidden" aria-hidden />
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
  );
}

/* ------------------------------ Checklist ------------------------------ */

export function ChecklistView({ draft }: { draft: Draft }) {
  const set = useDraftUpdate(draft.id);
  const items = buildChecklist(draft.type, draft.points, draft.questions);
  if (items.length === 0) return <p className="text-sm text-slate-600">No deliverables found yet.</p>;
  return (
    <ul className="space-y-1.5">
      {items.map((c) => (
        <li key={c.id} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm">
          <input id={`c-${c.id}`} type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={!!draft.checked[c.id]} onChange={(e) => set((d) => ({ ...d, checked: { ...d.checked, [c.id]: e.target.checked } }))} disabled={!c.confirmed} />
          <label htmlFor={`c-${c.id}`} className={c.confirmed ? "text-slate-900" : "text-amber-900"}>
            {c.text}
            {c.questionNo ? <span className="ml-1 text-indigo-700">(Q{c.questionNo})</span> : null}
          </label>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------ Questions ------------------------------ */

export function QuestionsView({ draft, copy }: { draft: Draft; copy: CopyFn }) {
  const set = useDraftUpdate(draft.id);
  const ranked = rankQuestions(draft.questions, draft.type);
  const { pack, more } = splitPack(ranked);
  const [error, setError] = useState<string | null>(null);
  const row = (q: (typeof ranked)[number], i: number) => (
    <li key={q.id} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
      <span className="mt-0.5 w-6 shrink-0 text-sm font-semibold text-slate-500">{i + 1}.</span>
      <div className="flex-1">
        <label className="sr-only" htmlFor={`q-${q.id}`}>Question {i + 1}</label>
        <textarea
          id={`q-${q.id}`}
          defaultValue={q.text}
          rows={2}
          maxLength={400}
          className="w-full resize-none rounded border border-transparent px-1 text-sm text-slate-900 hover:border-slate-200 focus:border-slate-300"
          onBlur={(e) => {
            const text = e.target.value.trim();
            if (text === q.text) return;
            const c = checkQuestion(text, draft.masked);
            setError(c.ok ? null : `Q${i + 1}: ${c.message} (saved anyway — it's your wording)`);
            set((d) => ({ ...d, questions: d.questions.map((x) => (x.id === q.id ? { ...x, text, origin: "user" } : x)) }));
          }}
        />
        <span className={`text-[11px] font-medium uppercase ${q.criticality === "critical" ? "text-rose-700" : q.criticality === "high" ? "text-amber-700" : "text-slate-500"}`}>{q.criticality} · {getDecision(q.decisionId)?.label}</span>
      </div>
      <button type="button" aria-label={`Remove question ${i + 1}`} className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => set((d) => ({ ...d, questions: d.questions.filter((x) => x.id !== q.id) }))}>
        <X className="size-4" aria-hidden />
      </button>
    </li>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => copy(toChatText(draft.questions, draft.type), "Message to client")} disabled={pack.length === 0}>
          <Copy className="size-4" aria-hidden /> Copy as message
        </Button>
        <Button onClick={() => copy(toQuestionsOnly(draft.questions, draft.type, true), "All questions")} disabled={ranked.length === 0}>Copy all {ranked.length}</Button>
      </div>
      <p className="text-xs text-slate-500">Ranked by impact on scope, cost and timeline. Red = critical, amber = high. The top {pack.length} go in the message.</p>
      {error && <p className="text-xs text-amber-800">{error}</p>}
      <ol className="space-y-2">{pack.map(row)}</ol>
      {more.length > 0 && (
        <details className="rounded-lg">
          <summary className="cursor-pointer text-sm font-medium text-slate-700">More questions ({more.length})</summary>
          <ol className="mt-2 space-y-2">{more.map((q, i) => row(q, pack.length + i))}</ol>
        </details>
      )}
    </div>
  );
}

/* ------------------------------ Trace ------------------------------ */

export function TraceView({ items }: { items: Draft["trace"] }) {
  if (items.length === 0) return <p className="text-sm text-slate-600">No agent trace for this draft (Limited mode runs rules only).</p>;
  return (
    <ol className="space-y-1 font-mono text-xs" aria-live="polite">
      {items.map((t) => (
        <li key={t.id} className={`rounded px-2 py-1 ${t.kind === "call" ? "bg-slate-50 text-slate-800" : t.kind === "result" ? (t.verdict === "rejected" || t.verdict === "error" ? "bg-rose-50 text-rose-900" : t.verdict === "demoted" || t.verdict === "open" ? "bg-amber-50 text-amber-950" : "bg-emerald-50 text-emerald-900") : t.kind === "error" ? "bg-rose-50 text-rose-900" : "bg-indigo-50 text-indigo-900"}`}>
          {t.round !== undefined && <span className="mr-1 text-slate-400">R{t.round}</span>}
          {t.name && <strong className="mr-1">{t.kind === "result" ? "←" : "→"} {t.name}</strong>}
          {t.verdict && <span className="mr-1 uppercase">[{t.verdict}]</span>}
          {t.text}
        </li>
      ))}
    </ol>
  );
}
