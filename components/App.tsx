"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Check, Copy, Download, FileText, Lock, MessageSquareReply, Printer, Square, Trash2, Wand2 } from "lucide-react";
import { detectProjectType } from "@/core/catalogue/catalogue";
import { toMarkdown, toChatText } from "@/core/brief";
import { maskText, maskedRangeToOriginal } from "@/core/privacy/mask";
import { scanText } from "@/core/rules/scan";
import { segmentSentences } from "@/core/text/segment";
import { MAX_REPLY_CHARS, MAX_REQUEST_CHARS, PROJECT_TYPES, PROJECT_TYPE_LABELS, type ProjectType } from "@/core/schemas";
import { useAgentRun } from "@/hooks/useAgentRun";
import { SAMPLES } from "@/lib/samples";
import { hashText, newId, useStore, type Draft } from "@/lib/store";
import { BriefView, ChecklistView, QuestionsView, ReviewBoard, TraceView, reconcile } from "./Panels";
import { Banner, Button, STATUS_META, SourceBadge, StatusChip } from "./ui";

type Health = "checking" | "ready" | "unconfigured" | "unreachable" | "offline";

function useHydrated() {
  return useSyncExternalStore(() => () => {}, () => true, () => false);
}

function useHealth(): Health {
  const [h, setH] = useState<Health>("checking");
  useEffect(() => {
    let alive = true;
    const check = () => {
      if (!navigator.onLine) return setH("offline");
      fetch("/api/health", { cache: "no-store" })
        .then((r) => r.json())
        .then((j: { agent: Health }) => alive && setH(j.agent))
        .catch(() => alive && setH("unreachable"));
    };
    check();
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      alive = false;
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);
  return h;
}

export default function App() {
  const hydrated = useHydrated();
  const health = useHealth();
  const { drafts, currentId, open, removeAll } = useStore();
  const current = currentId ? drafts[currentId] : undefined;
  const [toast, setToast] = useState<string | null>(null);
  const copy = (text: string, what: string) => {
    navigator.clipboard.writeText(text).then(
      () => setToast(`${what} copied`),
      () => setToast("Copy failed — select the text and copy it manually"),
    );
    setTimeout(() => setToast(null), 2500);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-2.5">
          <button type="button" onClick={() => open(null)} className="flex items-center gap-2 font-semibold tracking-tight">
            <span className="grid size-7 place-items-center rounded-lg bg-indigo-600 text-white"><FileText className="size-4" aria-hidden /></span>
            BriefReady
          </button>
          <HealthPill health={health} />
          <div className="ml-auto flex items-center gap-2">
            {hydrated && Object.keys(drafts).length > 0 && (
              <>
                <label className="sr-only" htmlFor="drafts">Saved drafts</label>
                <select id="drafts" value={currentId ?? ""} onChange={(e) => open(e.target.value || null)} className="max-w-48 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
                  <option value="">New request…</option>
                  {Object.values(drafts).sort((a, b) => b.updatedAt - a.updatedAt).map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
                <Button variant="danger" onClick={() => confirm("Delete all drafts stored in this browser?") && removeAll()}>
                  <Trash2 className="size-4" aria-hidden /> Delete all
                </Button>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5">
        {!hydrated ? <p className="text-sm text-slate-500">Loading…</p> : current ? <Workspace draft={current} health={health} copy={copy} /> : <Composer health={health} />}
      </main>
      <footer className="border-t border-slate-200 py-3 text-center text-xs text-slate-500 print:hidden">
        <Lock className="mr-1 inline size-3" aria-hidden /> Drafts stay in your browser. Contact details are masked before analysis; nothing is stored on our server. Requests are analysed by Anthropic’s Claude — see Anthropic’s data-use terms at anthropic.com/legal.
      </footer>
      {toast && <div role="status" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white shadow-lg"><Check className="mr-1 inline size-4" aria-hidden />{toast}</div>}
    </div>
  );
}

function HealthPill({ health }: { health: Health }) {
  const map: Record<Health, [string, string]> = {
    checking: ["Checking agent…", "bg-slate-100 text-slate-700"],
    ready: ["AI agent ready", "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600/25"],
    unconfigured: ["Limited mode · rules only", "bg-amber-50 text-amber-900 ring-1 ring-amber-600/30"],
    unreachable: ["Limited mode · agent unreachable", "bg-amber-50 text-amber-900 ring-1 ring-amber-600/30"],
    offline: ["Offline · Limited mode", "bg-amber-50 text-amber-900 ring-1 ring-amber-600/30"],
  };
  const [label, cls] = map[health];
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>{label}</span>;
}

/* ------------------------------ Composer ------------------------------ */

function Composer({ health }: { health: Health }) {
  const [text, setText] = useState("");
  const [typeChoice, setTypeChoice] = useState<ProjectType | "auto">("auto");
  const add = useStore((s) => s.add);
  const drafts = useStore((s) => s.drafts);
  const { analyse } = useAgentRun();
  const mask = useMemo(() => maskText(text), [text]);
  const hints = useMemo(() => scanText(mask.masked).filter((h) => !h.weak), [mask.masked]);
  const masked = mask.counts.EMAIL + mask.counts.PHONE + mask.counts.LINK;
  const tooLong = text.length > MAX_REQUEST_CHARS;

  async function start() {
    const t = text.trim();
    if (!t || tooLong) return;
    const m = maskText(t);
    const type = typeChoice === "auto" ? detectProjectType(m.masked) : typeChoice;
    const hash = await hashText(`${typeChoice}|${m.masked}`);
    const cached = Object.values(drafts).find((d) => d.hash === hash && d.run.status === "done");
    if (cached && confirm("You analysed this exact request before. Open the saved result instead of running again?")) return useStore.getState().open(cached.id);
    const d: Draft = {
      id: newId(), hash, title: t.replace(/\s+/g, " ").slice(0, 48) + (t.length > 48 ? "…" : ""), createdAt: Date.now(), updatedAt: Date.now(),
      original: t, masked: m.masked, maskEntries: m.entries, typeChoice, type, sentences: segmentSentences(m.masked), points: [], questions: [], coverage: null, trace: [],
      run: { mode: "agent", status: "idle", limit: null, filledByRules: false, stats: null, message: null }, overrides: {}, checked: {}, reply: null, replies: [],
    };
    add(d);
    void analyse(d);
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Turn a vague client request into a brief you can defend.</h1>
        <p className="mt-2 text-slate-600">Paste one project request. An AI agent separates what the client <strong>confirmed</strong> (with their exact words) from what is <strong>unclear</strong> and what is <strong>missing</strong>, then drafts the questions to send. Nothing is invented: open items read “To be confirmed”.</p>
      </div>
      {(health === "unconfigured" || health === "unreachable" || health === "offline") && <Banner tone="warn"><strong>Limited mode:</strong> the AI agent is not available right now, so BriefReady runs its rule engine only (no AI). Results are conservative.</Banner>}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <label htmlFor="request" className="mb-1.5 block text-sm font-medium">Client request</label>
        <textarea id="request" value={text} onChange={(e) => setText(e.target.value)} rows={9} placeholder="e.g. “Build a modern website quickly.”" className="w-full resize-y rounded-lg border border-slate-300 p-3 text-[15px] leading-relaxed focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200" aria-describedby="request-help" />
        <div id="request-help" className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className={tooLong ? "font-semibold text-rose-700" : ""}>{text.length.toLocaleString()} / {MAX_REQUEST_CHARS.toLocaleString()} characters{tooLong ? " — please trim the request (nothing is cut silently)" : ""}</span>
          {text && <span>Instant scan: {hints.length} flag{hints.length === 1 ? "" : "s"} ({hints.slice(0, 4).map((h) => `“${h.text}”`).join(", ")}{hints.length > 4 ? "…" : ""})</span>}
          {masked > 0 && <span className="text-emerald-700"><Lock className="mr-0.5 inline size-3" aria-hidden />{masked} contact detail{masked === 1 ? "" : "s"} will be masked</span>}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label className="text-sm" htmlFor="ptype">Project type</label>
          <select id="ptype" value={typeChoice} onChange={(e) => setTypeChoice(e.target.value as ProjectType | "auto")} className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
            <option value="auto">Auto-detect{text ? ` (${PROJECT_TYPE_LABELS[detectProjectType(mask.masked)]})` : ""}</option>
            {PROJECT_TYPES.map((t) => <option key={t} value={t}>{PROJECT_TYPE_LABELS[t]}</option>)}
          </select>
          <Button variant="primary" className="ml-auto px-4 py-2" onClick={start} disabled={!text.trim() || tooLong}>
            <Wand2 className="size-4" aria-hidden /> Analyse
          </Button>
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm font-medium text-slate-700">Or try a sample</p>
        <div className="flex flex-wrap gap-2">
          {SAMPLES.map((s) => <Button key={s.id} onClick={() => setText(s.text)}>{s.label}</Button>)}
        </div>
      </div>
      <p className="text-xs text-slate-500">Names and addresses can’t be detected reliably — remove anything sensitive before analysing.</p>
    </div>
  );
}

/* ------------------------------ Workspace ------------------------------ */

const TABS = ["Review", "Brief", "Checklist", "Questions", "Agent trace"] as const;

function Workspace({ draft, health, copy }: { draft: Draft; health: Health; copy: (t: string, w: string) => void }) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Review");
  const [selected, setSelected] = useState<string | null>(null);
  const [showReply, setShowReply] = useState(false);
  const { analyse, stop } = useAgentRun();
  const open = useStore((s) => s.open);
  const running = draft.run.status === "running";
  const md = () => toMarkdown({ title: draft.title, original: draft.original, type: draft.type, points: draft.points, questions: draft.questions, overrides: draft.overrides });
  const s = draft.run.stats;

  function download() {
    const blob = new Blob([md()], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "brief.md";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="ghost" onClick={() => open(null)}><ArrowLeft className="size-4" aria-hidden /> New request</Button>
        <span className="text-sm text-slate-600">{PROJECT_TYPE_LABELS[draft.type]} request</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {running ? (
            <Button variant="danger" onClick={stop}><Square className="size-4" aria-hidden /> Stop</Button>
          ) : (
            <Button onClick={() => void analyse(draft)} disabled={health === "offline"}>Re-run</Button>
          )}
          <Button onClick={() => setShowReply((v) => !v)} disabled={running}><MessageSquareReply className="size-4" aria-hidden /> Paste client reply</Button>
          <Button onClick={() => copy(md(), "Brief (Markdown)")} disabled={running}><Copy className="size-4" aria-hidden /> Copy brief</Button>
          <Button variant="primary" onClick={() => copy(toChatText(draft.questions, draft.type), "Questions message")} disabled={running || draft.questions.length === 0}><Copy className="size-4" aria-hidden /> Copy questions</Button>
          <Button variant="ghost" onClick={download} aria-label="Download Markdown"><Download className="size-4" aria-hidden /></Button>
          <Button variant="ghost" onClick={() => { setTab("Brief"); setTimeout(() => window.print(), 50); }} aria-label="Print brief"><Printer className="size-4" aria-hidden /></Button>
        </div>
      </div>

      <div className="print:hidden">
        {running && <Banner tone="info"><span className="mr-2 inline-block size-2 animate-pulse rounded-full bg-indigo-600" aria-hidden />The agent is working — {draft.points.filter((p) => p.status !== "missing").length} points recorded so far. Watch it in “Agent trace”.</Banner>}
        {draft.run.mode === "safe" && <Banner tone="warn"><strong>Limited mode.</strong> {draft.run.message ?? "Rules only, no AI."}</Banner>}
        {draft.run.mode === "agent" && !running && draft.run.status === "done" && (draft.run.limit || draft.run.message) && (
          <Banner tone="warn">{draft.run.limit ? `The agent stopped early (${draft.run.limit}). Verified results are kept${draft.run.filledByRules ? "; open items were filled by rules" : ""}.` : ""} {draft.run.message}</Banner>
        )}
      </div>

      {showReply && <ReplyPanel draft={draft} onClose={() => setShowReply(false)} />}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <SourcePane draft={draft} selected={selected} onSelect={(id) => { setSelected(id); setTab("Review"); if (id) setTimeout(() => document.getElementById(`point-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 30); }} />
        <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm print:border-0 print:shadow-none">
          <div role="tablist" aria-label="Result views" className="mb-3 flex flex-wrap gap-1 border-b border-slate-200 pb-2 print:hidden">
            {TABS.map((t) => (
              <button key={t} role="tab" type="button" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${tab === t ? "bg-indigo-600 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
                {t}{t === "Questions" ? ` (${Math.min(7, draft.questions.length)})` : ""}
              </button>
            ))}
          </div>
          <div role="tabpanel" aria-label={tab}>
            {tab === "Review" && <ReviewBoard draft={draft} selected={selected} onSelect={(id) => setSelected(id)} />}
            {tab === "Brief" && <BriefView draft={draft} />}
            {tab === "Checklist" && <ChecklistView draft={draft} />}
            {tab === "Questions" && <QuestionsView draft={draft} copy={copy} />}
            {tab === "Agent trace" && (
              <div className="space-y-2">
                {s && <p className="text-xs text-slate-600">{s.rounds} tool rounds · {s.quotesVerified} quotes verified · {s.quotesRejected} rejected · {s.quotesFixed} fixed · {s.pointsChallenged} challenged · {s.pointsDemoted} demoted · {(s.ms / 1000).toFixed(1)} s</p>}
                <TraceView items={draft.trace} />
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

/* ------------------------------ Source pane ------------------------------ */

function SourcePane({ draft, selected, onSelect }: { draft: Draft; selected: string | null; onSelect: (id: string | null) => void }) {
  const [showMasked, setShowMasked] = useState(false);
  const text = showMasked ? draft.masked : draft.original;
  const marks = useMemo(() => {
    const out: { start: number; end: number; id: string; status: "confirmed" | "unclear" }[] = [];
    for (const p of draft.points) {
      if (p.status === "missing" || p.source === "reply" || p.edited) continue;
      for (const sp of p.spans) {
        const r = showMasked ? sp : maskedRangeToOriginal(sp.start, sp.end, draft.maskEntries);
        out.push({ ...r, id: p.id, status: p.status });
      }
    }
    return out.sort((a, b) => a.start - b.start || b.end - a.end);
  }, [draft.points, draft.maskEntries, showMasked]);

  const pieces: React.ReactNode[] = [];
  let cursor = 0;
  for (const m of marks) {
    if (m.start < cursor) continue; // overlapping highlight: first one wins
    if (m.start > cursor) pieces.push(text.slice(cursor, m.start));
    pieces.push(
      <mark key={`${m.id}-${m.start}`} className={`cursor-pointer rounded px-0.5 underline decoration-2 underline-offset-2 ${STATUS_META[m.status].mark} ${selected === m.id ? "ring-2 ring-indigo-500" : ""}`} onClick={() => onSelect(m.id)} title={STATUS_META[m.status].label}>
        {text.slice(m.start, m.end)}
        <span className="sr-only"> ({STATUS_META[m.status].label})</span>
      </mark>,
    );
    cursor = m.end;
  }
  pieces.push(text.slice(cursor));

  const cov = draft.coverage;
  const accounted = cov ? cov.total - cov.unlinked.length : 0;
  const masked = draft.maskEntries.length;
  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-16 lg:self-start print:hidden">
      <div className="flex items-center gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Original request</h2>
        <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
          <input type="checkbox" checked={showMasked} onChange={(e) => setShowMasked(e.target.checked)} className="accent-indigo-600" /> Show what the AI sees
        </label>
      </div>
      <p className="whitespace-pre-wrap text-[15px] leading-7 text-slate-900">{pieces}</p>
      <div className="flex flex-wrap gap-2 text-xs"><StatusChip status="confirmed" /><StatusChip status="unclear" /><span className="text-slate-500">Click a highlight to open its point.</span></div>
      {cov && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-slate-600"><span>Coverage</span><span>{accounted} of {cov.total} sentences accounted for{cov.noRequirement.length ? ` (${cov.noRequirement.length} “no requirement”)` : ""}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={cov.total} aria-valuenow={accounted} aria-label="Coverage"><div className="h-full bg-indigo-600 transition-all" style={{ width: `${cov.total ? (accounted / cov.total) * 100 : 0}%` }} /></div>
        </div>
      )}
      <p className="text-xs text-slate-600"><Lock className="mr-1 inline size-3" aria-hidden />{masked ? `${masked} contact detail${masked === 1 ? "" : "s"} masked before analysis` : "Contact details are masked before analysis (none found here)"} · nothing is stored on a server</p>
    </section>
  );
}

/* ------------------------------ Reply merge (I2) ------------------------------ */

function ReplyPanel({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const [text, setText] = useState("");
  const { mergeReply } = useAgentRun();
  const update = useStore((s) => s.update);
  const r = draft.reply;
  const decide = (id: string, v: "accepted" | "rejected") =>
    update(draft.id, (d) => {
      if (!d.reply) return d;
      const p = d.reply.proposals.find((x) => x.id === id);
      let points = d.points;
      if (v === "accepted" && p) {
        // An explicit answer resolves the decision's open items; an unclear answer is added alongside.
        if (p.status === "confirmed") points = points.filter((x) => x.decisionId !== p.decisionId || x.status === "confirmed");
        points = [...points.filter((x) => x.id !== p.id), p];
      }
      return reconcile({ ...d, points, reply: { ...d.reply, decided: { ...d.reply.decided, [id]: v } } });
    });
  const pending = r?.proposals.filter((p) => !r.decided[p.id]) ?? [];
  const applyFollowUps = () =>
    update(draft.id, (d) => (d.reply ? { ...d, questions: [...d.questions.filter((q) => !d.reply!.followUps.some((f) => f.decisionId === q.decisionId)), ...d.reply.followUps] } : d));

  return (
    <section className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/40 p-4" aria-label="Client reply">
      <div className="flex items-center gap-2"><h2 className="font-semibold">Client reply</h2><Button variant="ghost" className="ml-auto" onClick={onClose}>Close</Button></div>
      {!r || r.status === "error" ? (
        <>
          {r?.message && <Banner tone="warn">{r.message}</Banner>}
          <label htmlFor="reply" className="sr-only">Paste the client’s reply</label>
          <textarea id="reply" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the client’s answer to your questions…" className="w-full rounded-lg border border-slate-300 bg-white p-3 text-sm" />
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>{text.length} / {MAX_REPLY_CHARS}</span>
            <Button variant="primary" className="ml-auto" disabled={!text.trim() || text.length > MAX_REPLY_CHARS} onClick={() => { const m = maskText(text.trim()); void mergeReply(draft, { original: text.trim(), masked: m.masked, maskEntries: m.entries }); }}>Merge reply</Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-slate-700">{r.status === "running" ? "The follow-up agent is reading the reply…" : `${r.proposals.length} proposed change${r.proposals.length === 1 ? "" : "s"}, each quoting the reply. Nothing changes until you accept it.`}</p>
          {pending.length > 1 && <Button onClick={() => pending.forEach((p) => decide(p.id, "accepted"))}>Accept all ({pending.length})</Button>}
          <ul className="space-y-2">
            {r.proposals.map((p) => {
              const before = draft.points.filter((x) => x.decisionId === p.decisionId && x.id !== p.id);
              const state = r.decided[p.id];
              return (
                <li key={p.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip status={p.status} /> <strong>{p.claim}</strong> <SourceBadge source="reply" />
                    {state ? <span className="ml-auto text-xs font-semibold uppercase text-slate-500">{state}</span> : (
                      <span className="ml-auto flex gap-1"><Button variant="primary" onClick={() => decide(p.id, "accepted")}>Accept</Button><Button onClick={() => decide(p.id, "rejected")}>Reject</Button></span>
                    )}
                  </div>
                  <p className="mt-1 text-slate-700">Reply said: “{p.quote}”</p>
                  <p className="mt-1 text-xs text-slate-500">Before: {before.length ? before.map((b) => `${STATUS_META[b.status].label} — ${b.claim}`).join("; ") : "nothing recorded"}</p>
                </li>
              );
            })}
          </ul>
          {r.status === "done" && r.followUps.length > 0 && (
            <div className="rounded-lg bg-white p-3 text-sm ring-1 ring-slate-200">
              <p className="font-medium">Follow-up questions</p>
              <ol className="ml-5 list-decimal">{r.followUps.map((q) => <li key={q.id}>{q.text}</li>)}</ol>
              <Button className="mt-2" onClick={applyFollowUps}>Add to question pack</Button>
            </div>
          )}
          {r.status === "done" && <Button variant="ghost" onClick={() => update(draft.id, (d) => ({ ...d, reply: null }))}>Paste another reply</Button>}
        </>
      )}
    </section>
  );
}
