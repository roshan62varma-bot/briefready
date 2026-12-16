"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Check, ChevronDown, Copy, Download, Lock, MessageSquareReply, Plus, Printer, RotateCw, Square, Trash2 } from "lucide-react";
import { toChatText, toMarkdown } from "@/core/brief";
import { maskText, maskedRangeToOriginal } from "@/core/privacy/mask";
import { MAX_REPLY_CHARS, PROJECT_TYPE_LABELS } from "@/core/schemas";
import { useAgentRun } from "@/hooks/useAgentRun";
import { useStore, type Draft } from "@/lib/store";
import { Landing, type Health } from "./Landing";
import { BriefView, ChecklistView, QuestionsView, ReviewBoard, TraceView, reconcile } from "./Panels";
import { Banner, Button, Logo, STATUS_META, SourceBadge, StatusChip } from "./ui";

function useHydrated() {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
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
  const drafts = useStore((s) => s.drafts);
  const currentId = useStore((s) => s.currentId);
  const current = currentId ? drafts[currentId] : undefined;
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const copy = (text: string, what: string) => {
    const id = Date.now();
    navigator.clipboard.writeText(text).then(
      () => setToast({ id, text: `${what} copied` }),
      () => setToast({ id, text: "Copy was blocked. Select the text and copy it yourself." }),
    );
    setTimeout(() => setToast((t) => (t?.id === id ? null : t)), 2600);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-sheet focus:px-3 focus:py-2">
        Skip to content
      </a>
      <Header health={health} inWorkspace={!!current} hydrated={hydrated} />
      <main id="main" className="flex-1">
        {/* Server render (and no-JS visitors) get the landing page; a saved review in localStorage opens after hydration. */}
        {hydrated && current ? <Workspace draft={current} health={health} copy={copy} /> : <Landing health={health} />}
      </main>
      <Footer />
      {toast && (
        <div role="status" className="toast-in fixed bottom-5 left-1/2 z-50 flex items-center gap-2 rounded-xl bg-ink px-4 py-2.5 text-sm text-white shadow-xl">
          <Check className="size-4 text-hl-mint" aria-hidden strokeWidth={3} />
          {toast.text}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Header ------------------------------ */

function Header({ health, inWorkspace, hydrated }: { health: Health; inWorkspace: boolean; hydrated: boolean }) {
  const drafts = useStore((s) => s.drafts);
  const currentId = useStore((s) => s.currentId);
  const open = useStore((s) => s.open);
  const list = Object.values(drafts).sort((a, b) => b.updatedAt - a.updatedAt);
  const home = () => {
    open(null);
    window.scrollTo({ top: 0 });
  };
  return (
    <header className="sticky top-0 z-30 border-b border-rule/80 bg-paper/85 backdrop-blur-md print:hidden">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-5">
        <button type="button" onClick={home} className="flex items-center gap-2 rounded-lg text-[17px] font-bold tracking-[-0.02em]" aria-label="BriefReady home">
          <Logo className="size-7" />
          BriefReady
        </button>
        {!inWorkspace && (
          <nav aria-label="Sections" className="ml-4 hidden items-center gap-1 text-sm text-ink-2 md:flex">
            <a href="#how" className="rounded-lg px-2.5 py-1.5 hover:bg-ink/5 hover:text-ink">How it works</a>
            <a href="#rules" className="rounded-lg px-2.5 py-1.5 hover:bg-ink/5 hover:text-ink">The rules</a>
            <a href="#privacy" className="rounded-lg px-2.5 py-1.5 hover:bg-ink/5 hover:text-ink">Privacy</a>
          </nav>
        )}
        <div className="ml-auto flex items-center gap-2">
          <HealthPill health={health} />
          {hydrated && list.length > 0 && <DraftsMenu list={list} currentId={currentId} />}
          {inWorkspace ? (
            <Button variant="primary" onClick={home}>
              <Plus className="size-4" aria-hidden /> New request
            </Button>
          ) : (
            <a href="#start" className="hidden rounded-[10px] bg-ink px-3.5 py-1.5 text-sm font-medium text-white transition-colors hover:bg-cobalt sm:inline-flex">
              Review a request
            </a>
          )}
        </div>
      </div>
    </header>
  );
}

function DraftsMenu({ list, currentId }: { list: Draft[]; currentId: string | null }) {
  const [openMenu, setOpenMenu] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const open = useStore((s) => s.open);
  const remove = useStore((s) => s.remove);
  const removeAll = useStore((s) => s.removeAll);
  useEffect(() => {
    if (!openMenu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpenMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [openMenu]);
  return (
    <div ref={ref} className="relative">
      <Button variant="ghost" onClick={() => setOpenMenu((v) => !v)} aria-expanded={openMenu} aria-haspopup="true">
        Saved reviews <span className="rounded-full bg-ink/8 px-1.5 text-xs tabular-nums">{list.length}</span>
        <ChevronDown className={`size-4 transition-transform ${openMenu ? "rotate-180" : ""}`} aria-hidden />
      </Button>
      {openMenu && (
        <div className="arrive absolute right-0 top-full mt-2 w-80 overflow-hidden rounded-xl bg-sheet shadow-2xl ring-1 ring-rule">
          <ul className="max-h-80 overflow-y-auto py-1.5">
            {list.map((d) => (
              <li key={d.id} className={`group flex items-center gap-1 px-1.5 ${d.id === currentId ? "bg-cobalt-wash" : ""}`}>
                <button type="button" onClick={() => { open(d.id); setOpenMenu(false); window.scrollTo({ top: 0 }); }} className="min-w-0 flex-1 rounded-lg px-2 py-2 text-left hover:bg-paper">
                  <span className="block truncate font-serif text-[15px] text-ink">{d.title}</span>
                  <span className="text-xs text-ink-3">{PROJECT_TYPE_LABELS[d.type]}, {new Date(d.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
                </button>
                <button type="button" aria-label={`Delete review: ${d.title}`} onClick={() => remove(d.id)} className="rounded-lg p-2 text-ink-3 opacity-60 hover:bg-pencil-wash hover:text-pencil group-hover:opacity-100">
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <div className="border-t border-rule p-2">
            <button type="button" onClick={() => { if (confirm("Delete every saved review from this browser? This can’t be undone.")) { removeAll(); setOpenMenu(false); } }} className="w-full rounded-lg px-2 py-2 text-left text-sm font-medium text-pencil hover:bg-pencil-wash">
              Delete all saved reviews
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function HealthPill({ health }: { health: Health }) {
  const map: Record<Health, [string, string, string]> = {
    checking: ["Connecting", "bg-ink/5 text-ink-2", "bg-ink-3"],
    ready: ["AI agent ready", "bg-hl-mint/45 text-emerald-950", "bg-emerald-600"],
    unconfigured: ["Limited mode", "bg-hl-yellow/50 text-amber-950", "bg-amber-500"],
    unreachable: ["Limited mode", "bg-hl-yellow/50 text-amber-950", "bg-amber-500"],
    offline: ["Offline", "bg-hl-yellow/50 text-amber-950", "bg-amber-500"],
  };
  const [label, cls, dot] = map[health];
  const title = health === "ready" ? "The AI agent is connected." : health === "checking" ? "Checking the AI agent." : "The AI agent is unavailable, so reviews use the rule engine only.";
  return (
    <span title={title} className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium sm:inline-flex ${cls}`}>
      <span className={`size-1.5 rounded-full ${dot} ${health === "checking" ? "pulse-dot" : ""}`} aria-hidden />
      {label}
    </span>
  );
}

function Footer() {
  return (
    <footer id="privacy" className="scroll-mt-16 border-t border-rule bg-paper print:hidden">
      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-12 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div>
          <div className="flex items-center gap-2 font-bold tracking-[-0.02em]">
            <Logo className="size-6" /> BriefReady
          </div>
          <p className="mt-2 text-sm text-ink-3">Built by team AIBeast for the TryHackingMe Hackathon.</p>
        </div>
        <ul className="grid gap-5 text-sm text-ink-2 sm:grid-cols-3">
          <li>
            <p className="font-semibold text-ink">Masked in your browser</p>
            <p className="mt-1 leading-relaxed">Emails, phone numbers and links are replaced with placeholders before the request leaves your device.</p>
          </li>
          <li>
            <p className="font-semibold text-ink">Nothing stored on a server</p>
            <p className="mt-1 leading-relaxed">Reviews are saved in this browser only. Delete them any time from Saved reviews.</p>
          </li>
          <li>
            <p className="font-semibold text-ink">Analysed by Google Gemini</p>
            <p className="mt-1 leading-relaxed">Only the masked text is sent to Google’s Gemini API (free tier). Google may use free-tier inputs to improve its products, so don’t paste anything confidential even after masking.</p>
          </li>
        </ul>
      </div>
    </footer>
  );
}

/* ------------------------------ Agent progress strip ------------------------------ */

const STEPS: { tool: string; label: string }[] = [
  { tool: "load_catalogue", label: "Plan" },
  { tool: "record_point", label: "Record points" },
  { tool: "challenge_points", label: "Challenge" },
  { tool: "check_coverage", label: "Coverage" },
  { tool: "draft_question", label: "Questions" },
  { tool: "finish_review", label: "Goal check" },
];

function AgentStrip({ draft }: { draft: Draft }) {
  const running = draft.run.status === "running";
  if (draft.run.mode === "safe") {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-hl-yellow/30 px-4 py-2.5 text-sm text-amber-950">
        <span className="size-2 rounded-full bg-amber-500" aria-hidden />
        <span>
          <strong>Limited mode.</strong> {draft.run.message ?? "Reviewed by the rule engine, no AI."}
        </span>
      </div>
    );
  }
  const seen = new Set(draft.trace.filter((t) => t.kind === "result").map((t) => t.name));
  const lastCall = [...draft.trace].reverse().find((t) => t.kind === "call")?.name;
  const s = draft.run.stats;
  return (
    <div className="flex flex-wrap items-center gap-x-1 gap-y-2 rounded-xl bg-sheet px-3 py-2 ring-1 ring-rule" aria-label="Agent progress">
      {STEPS.map((step, i) => {
        const done = seen.has(step.tool) || (!running && draft.run.status === "done" && !draft.run.limit);
        const active = running && lastCall === step.tool;
        return (
          <div key={step.tool} className="flex items-center">
            {i > 0 && <span className={`mx-1 h-px w-4 sm:w-6 ${done || active ? "bg-cobalt/50" : "bg-rule"}`} aria-hidden />}
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${active ? "bg-cobalt text-white" : done ? "bg-cobalt-wash text-cobalt-deep" : "text-ink-3"}`}>
              {active ? <span className="pulse-dot size-1.5 rounded-full bg-white" aria-hidden /> : done ? <Check className="size-3" strokeWidth={3} aria-hidden /> : <span className="size-1.5 rounded-full bg-rule" aria-hidden />}
              {step.label}
              {active && <span className="sr-only"> (in progress)</span>}
            </span>
          </div>
        );
      })}
      <span className="ml-auto pl-2 text-xs tabular-nums text-ink-3">
        {running ? "Working" : s ? `${s.rounds} rounds, ${(s.ms / 1000).toFixed(1)} s` : ""}
      </span>
    </div>
  );
}

/* ------------------------------ Workspace ------------------------------ */

const TABS = ["Review", "Brief", "Checklist", "Questions", "Agent trace"] as const;
type Tab = (typeof TABS)[number];

function Tabs({ tab, setTab, counts }: { tab: Tab; setTab: (t: Tab) => void; counts: Partial<Record<Tab, number>> }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [ind, setInd] = useState({ left: 0, width: 0 });
  useLayoutEffect(() => {
    const el = refs.current[tab];
    if (el) setInd({ left: el.offsetLeft, width: el.offsetWidth });
  }, [tab, counts.Questions]);
  const onKey = (e: React.KeyboardEvent) => {
    const i = TABS.indexOf(tab);
    const next = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(i - 1 + TABS.length) % TABS.length] : null;
    if (next) {
      e.preventDefault();
      setTab(next);
      refs.current[next]?.focus();
    }
  };
  return (
    <div role="tablist" aria-label="Result views" onKeyDown={onKey} className="relative flex gap-0.5 overflow-x-auto rounded-xl bg-paper p-1">
      <span className="absolute bottom-1 top-1 rounded-lg bg-sheet shadow-sm ring-1 ring-rule transition-all duration-300 ease-[cubic-bezier(0.2,0.7,0.2,1)]" style={{ left: ind.left, width: ind.width }} aria-hidden />
      {TABS.map((t) => (
        <button
          key={t}
          ref={(el) => {
            refs.current[t] = el;
          }}
          role="tab"
          id={`tab-${t}`}
          aria-controls="tabpanel"
          type="button"
          tabIndex={tab === t ? 0 : -1}
          aria-selected={tab === t}
          onClick={() => setTab(t)}
          className={`relative z-10 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${tab === t ? "text-ink" : "text-ink-3 hover:text-ink"}`}
        >
          {t}
          {counts[t] !== undefined && <span className="ml-1.5 tabular-nums text-ink-3">{counts[t]}</span>}
        </button>
      ))}
    </div>
  );
}

function Workspace({ draft, health, copy }: { draft: Draft; health: Health; copy: (t: string, w: string) => void }) {
  const [tab, setTab] = useState<Tab>("Review");
  const [selected, setSelected] = useState<string | null>(null);
  const [showReply, setShowReply] = useState(false);
  const [more, setMore] = useState(false);
  const { analyse, stop } = useAgentRun();
  const open = useStore((s) => s.open);
  const running = draft.run.status === "running";
  const md = () => toMarkdown({ title: draft.title, original: draft.original, type: draft.type, points: draft.points, questions: draft.questions, overrides: draft.overrides });

  function download() {
    const blob = new Blob([md()], { type: "text/markdown;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "brief.md";
    a.click();
    URL.revokeObjectURL(a.href);
    setMore(false);
  }

  const selectPoint = (id: string | null) => {
    setSelected(id);
    setTab("Review");
    if (id) setTimeout(() => document.getElementById(`point-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 40);
  };

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-5 py-6">
      <div className="flex flex-wrap items-start gap-3 print:hidden">
        <button type="button" onClick={() => open(null)} className="mt-1 rounded-lg p-1.5 text-ink-3 hover:bg-ink/5 hover:text-ink" aria-label="Back to start">
          <ArrowLeft className="size-5" aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate font-serif text-2xl italic leading-tight text-ink">“{draft.title}”</h1>
          <p className="mt-0.5 text-sm text-ink-3">
            {PROJECT_TYPE_LABELS[draft.type]} request, reviewed {new Date(draft.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {running ? (
            <Button variant="danger" onClick={stop}>
              <Square className="size-3.5 fill-current" aria-hidden /> Stop
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => void analyse(draft, { agent: health !== "unconfigured" })} disabled={health === "offline"} title="Run the review again">
              <RotateCw className="size-4" aria-hidden /> Re-run
            </Button>
          )}
          <Button onClick={() => setShowReply((v) => !v)} disabled={running} aria-expanded={showReply}>
            <MessageSquareReply className="size-4" aria-hidden /> Add client reply
          </Button>
          <Button onClick={() => copy(md(), "Brief")} disabled={running}>
            <Copy className="size-4" aria-hidden /> Copy brief
          </Button>
          <Button variant="primary" onClick={() => copy(toChatText(draft.questions, draft.type), "Questions")} disabled={running || draft.questions.length === 0}>
            <Copy className="size-4" aria-hidden /> Copy questions
          </Button>
          <div className="relative">
            <Button variant="ghost" onClick={() => setMore((v) => !v)} aria-expanded={more} aria-label="More export options">
              <ChevronDown className="size-4" aria-hidden />
            </Button>
            {more && (
              <div className="arrive absolute right-0 top-full z-20 mt-2 w-52 rounded-xl bg-sheet p-1.5 shadow-2xl ring-1 ring-rule">
                <button type="button" onClick={download} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-paper">
                  <Download className="size-4" aria-hidden /> Download Markdown
                </button>
                <button type="button" onClick={() => { setMore(false); setTab("Brief"); setTimeout(() => window.print(), 80); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm hover:bg-paper">
                  <Printer className="size-4" aria-hidden /> Print the brief
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-2 print:hidden">
        <AgentStrip draft={draft} />
        {draft.run.mode === "agent" && !running && draft.run.status === "done" && (draft.run.limit || draft.run.message) && (
          <Banner tone="warn">
            {draft.run.limit ? `The agent stopped early (${draft.run.limit}). Verified results are kept${draft.run.filledByRules ? " and the rule engine filled the open items" : ""}. ` : ""}
            {draft.run.message}
          </Banner>
        )}
      </div>

      {showReply && <ReplyPanel draft={draft} onClose={() => setShowReply(false)} />}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <SourcePane draft={draft} selected={selected} onSelect={selectPoint} />
        <section className="min-w-0 space-y-4 print:space-y-0">
          <div className="print:hidden">
            <Tabs tab={tab} setTab={setTab} counts={{ Review: draft.points.length, Questions: Math.min(7, draft.questions.length) }} />
          </div>
          <div role="tabpanel" id="tabpanel" aria-labelledby={`tab-${tab}`} key={tab} className="arrive">
            {tab === "Review" && <ReviewBoard draft={draft} selected={selected} onSelect={setSelected} running={running} />}
            {tab === "Brief" && <BriefView draft={draft} />}
            {tab === "Checklist" && <ChecklistView draft={draft} />}
            {tab === "Questions" && <QuestionsView draft={draft} copy={copy} />}
            {tab === "Agent trace" && <TraceView draft={draft} />}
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
    if (m.start < cursor) continue; // overlapping highlight: the first one wins
    if (m.start > cursor) pieces.push(text.slice(cursor, m.start));
    const isSel = selected === m.id;
    pieces.push(
      <mark
        key={`${m.id}-${m.start}-${showMasked}`}
        role="button"
        tabIndex={0}
        onClick={() => onSelect(isSel ? null : m.id)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(isSel ? null : m.id);
          }
        }}
        aria-pressed={isSel}
        className={`hl hl-sweep ${STATUS_META[m.status].hl} cursor-pointer text-ink transition-shadow ${isSel ? "shadow-[0_2px_0_0_var(--color-ink)]" : "hover:shadow-[0_2px_0_0_var(--color-ink-3)]"}`}
      >
        {text.slice(m.start, m.end)}
        <span className="sr-only"> ({STATUS_META[m.status].label})</span>
      </mark>,
    );
    cursor = m.end;
  }
  pieces.push(text.slice(cursor));

  const cov = draft.coverage;
  const accounted = cov ? cov.total - cov.unlinked.length : 0;
  const pct = cov && cov.total ? Math.round((accounted / cov.total) * 100) : 0;
  const masked = draft.maskEntries.length;
  return (
    <section aria-label="Original request" className="sheet min-w-0 self-start rounded-md lg:sticky lg:top-20 print:hidden">
      <div className="flex items-center gap-3 border-b border-rule px-5 py-3">
        <h2 className="text-sm font-semibold text-ink">The client’s words</h2>
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-xs text-ink-3">
          <span>Show what the AI sees</span>
          <span className="relative inline-flex">
            <input type="checkbox" checked={showMasked} onChange={(e) => setShowMasked(e.target.checked)} className="peer sr-only" />
            <span className="h-5 w-9 rounded-full bg-rule transition-colors peer-checked:bg-cobalt peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-cobalt" />
            <span className="absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform peer-checked:translate-x-4" />
          </span>
        </label>
      </div>
      <p className="max-h-[55vh] overflow-y-auto whitespace-pre-wrap px-5 py-5 font-serif text-[18px] leading-[1.8] text-ink">{pieces}</p>
      <div className="space-y-3 border-t border-rule px-5 py-4">
        {cov && (
          <div>
            <div className="mb-1.5 flex items-baseline justify-between text-xs text-ink-3">
              <span className="font-medium text-ink-2">Coverage</span>
              <span className="tabular-nums">
                {accounted} of {cov.total} sentences accounted for
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-paper" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Sentences accounted for">
              <div className={`h-full rounded-full transition-[width] duration-700 ${pct === 100 ? "bg-emerald-500" : "bg-cobalt"}`} style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
          <StatusChip status="confirmed" />
          <StatusChip status="unclear" />
          <span>Select a highlight to open its point.</span>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-ink-3">
          <Lock className="size-3" aria-hidden />
          {masked ? `${masked} contact ${masked === 1 ? "detail was" : "details were"} masked before the review` : "No contact details needed masking"}
        </p>
      </div>
    </section>
  );
}

/* ------------------------------ Client reply merge (I2) ------------------------------ */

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
  const applyFollowUps = () => update(draft.id, (d) => (d.reply ? { ...d, questions: [...d.questions.filter((q) => !d.reply!.followUps.some((f) => f.decisionId === q.decisionId)), ...d.reply.followUps] } : d));

  return (
    <section className="arrive sheet space-y-4 rounded-md p-5" aria-label="Client reply">
      <div className="flex items-center gap-2">
        <h2 className="text-lg font-semibold">The client replied</h2>
        <Button variant="ghost" className="ml-auto" onClick={onClose}>
          Close
        </Button>
      </div>
      {!r || r.status === "error" ? (
        <>
          {r?.message && <Banner tone="warn">{r.message}</Banner>}
          <p className="text-sm text-ink-2">Paste their answer. The agent proposes changes, each quoting the reply, and nothing changes until you accept it.</p>
          <label htmlFor="reply" className="sr-only">The client’s reply</label>
          <textarea id="reply" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="“Yes, 15 January is the go-live date. Budget is around ₹40,000.”" className="w-full rounded-lg bg-paper p-4 font-serif text-[16px] leading-relaxed ring-1 ring-rule placeholder:italic placeholder:text-ink-3/70 focus:outline-none focus:ring-2 focus:ring-cobalt" />
          <div className="flex items-center gap-2 text-xs text-ink-3">
            <span className="tabular-nums">
              {text.length.toLocaleString()} of {MAX_REPLY_CHARS.toLocaleString()} characters
            </span>
            <Button
              variant="primary"
              className="ml-auto"
              disabled={!text.trim() || text.length > MAX_REPLY_CHARS}
              onClick={() => {
                const m = maskText(text.trim());
                void mergeReply(draft, { original: text.trim(), masked: m.masked, maskEntries: m.entries });
              }}
            >
              Merge the reply
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="flex items-center gap-2 text-sm text-ink-2">
            {r.status === "running" && <span className="pulse-dot size-2 rounded-full bg-cobalt" aria-hidden />}
            {r.status === "running" ? "Reading the reply and matching it to open items." : r.proposals.length === 0 ? "The reply didn’t settle any open items." : `${r.proposals.length} proposed ${r.proposals.length === 1 ? "change" : "changes"}. Accept or reject each one.`}
          </p>
          {pending.length > 1 && <Button onClick={() => pending.forEach((p) => decide(p.id, "accepted"))}>Accept all {pending.length}</Button>}
          <ul className="space-y-2">
            {r.proposals.map((p) => {
              const before = draft.points.filter((x) => x.decisionId === p.decisionId && x.id !== p.id);
              const state = r.decided[p.id];
              return (
                <li key={p.id} className="arrive grid gap-3 rounded-xl bg-paper p-4 text-sm md:grid-cols-2">
                  <div>
                    <p className="text-xs font-medium text-ink-3">Before</p>
                    <p className="mt-1 text-ink-2 line-through decoration-pencil/50">{before.length ? before.map((b) => `${STATUS_META[b.status].label}: ${b.claim}`).join("; ") : "Nothing recorded"}</p>
                  </div>
                  <div>
                    <p className="flex items-center gap-2 text-xs font-medium text-ink-3">
                      After <SourceBadge source="reply" />
                    </p>
                    <p className="mt-1 flex items-center gap-2 font-medium text-ink">
                      <StatusChip status={p.status} compact /> {p.claim}
                    </p>
                    <p className="mt-1 font-serif text-[15px] italic text-ink-2">“{p.quote}”</p>
                  </div>
                  <div className="flex items-center gap-2 md:col-span-2">
                    {state ? (
                      <span className={`text-xs font-semibold ${state === "accepted" ? "text-emerald-700" : "text-ink-3"}`}>{state === "accepted" ? "Accepted" : "Rejected"}</span>
                    ) : (
                      <>
                        <Button variant="primary" onClick={() => decide(p.id, "accepted")}>
                          Accept
                        </Button>
                        <Button onClick={() => decide(p.id, "rejected")}>Reject</Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          {r.status === "done" && r.followUps.length > 0 && (
            <div className="rounded-xl bg-cobalt-wash p-4 text-sm">
              <p className="font-semibold">Follow-up questions</p>
              <ol className="ml-5 mt-1 list-decimal space-y-1">
                {r.followUps.map((q) => (
                  <li key={q.id}>{q.text}</li>
                ))}
              </ol>
              <Button className="mt-3" onClick={applyFollowUps}>
                Add to the question list
              </Button>
            </div>
          )}
          {r.status === "done" && (
            <Button variant="ghost" onClick={() => update(draft.id, (d) => ({ ...d, reply: null }))}>
              Paste another reply
            </Button>
          )}
        </>
      )}
    </section>
  );
}
