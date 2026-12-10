"use client";
import { useMemo, useRef, useState } from "react";
import { Lock, RotateCcw, Sparkles, Wand2 } from "lucide-react";
import { detectProjectType } from "@/core/catalogue/catalogue";
import { maskText, maskedRangeToOriginal } from "@/core/privacy/mask";
import { scanText } from "@/core/rules/scan";
import { segmentSentences } from "@/core/text/segment";
import { MAX_REQUEST_CHARS, PROJECT_TYPES, PROJECT_TYPE_LABELS, type ProjectType, type Status } from "@/core/schemas";
import { useAgentRun } from "@/hooks/useAgentRun";
import { SAMPLES } from "@/lib/samples";
import { hashText, newId, useStore, type Draft } from "@/lib/store";
import { Banner, Button, StatusChip } from "./ui";

export type Health = "checking" | "ready" | "unconfigured" | "unreachable" | "offline";

const BAKERY = SAMPLES[0]!.text;

/* ------------------------------ Hero proof sheet ------------------------------ */

const DEMO: { id: string; phrase: string; status: Exclude<Status, "missing">; title: string; detail: string }[] = [
  { id: "menu", phrase: "menu page", status: "confirmed", title: "Menu page", detail: "Stated plainly by the client." },
  { id: "form", phrase: "contact form", status: "confirmed", title: "Contact form", detail: "Stated plainly by the client." },
  { id: "modern", phrase: "modern", status: "unclear", title: "“Modern” is a taste, not a spec", detail: "Ask for two sites they like." },
  { id: "order", phrase: "online ordering if possible", status: "unclear", title: "Conditional feature", detail: "In scope or not? It changes the quote." },
  { id: "asap", phrase: "ASAP", status: "unclear", title: "No real deadline", detail: "ASAP is not a date." },
  { id: "launch", phrase: "launch event is on 15 January", status: "unclear", title: "An event, not a deadline", detail: "The skeptic stopped this becoming “Deadline: 15 Jan”." },
];
const STEP_MS = 420;
const START_MS = 500;

function ProofSheet() {
  const [run, setRun] = useState(0);
  const [active, setActive] = useState<string | null>(null);
  const pieces = useMemo(() => {
    const marks = DEMO.map((d, i) => ({ ...d, i, start: BAKERY.indexOf(d.phrase) })).filter((m) => m.start >= 0).sort((a, b) => a.start - b.start);
    const out: React.ReactNode[] = [];
    let cur = 0;
    for (const m of marks) {
      out.push(BAKERY.slice(cur, m.start));
      out.push(
        <mark
          key={m.id}
          onMouseEnter={() => setActive(m.id)}
          onMouseLeave={() => setActive(null)}
          className={`hl hl-sweep ${m.status === "confirmed" ? "hl-mint" : "hl-yellow"} text-ink transition-shadow ${active === m.id ? "shadow-[0_2px_0_0_var(--color-ink)]" : ""}`}
          style={{ animationDelay: `${START_MS + m.i * STEP_MS}ms` }}
        >
          {m.phrase}
        </mark>,
      );
      cur = m.start + m.phrase.length;
    }
    out.push(BAKERY.slice(cur));
    return out;
  }, [active]);
  const missingDelay = START_MS + DEMO.length * STEP_MS;

  return (
    <div key={run} className="sheet relative rounded-md">
      <div className="flex items-center gap-2 border-b border-rule px-5 py-3 text-sm text-ink-3">
        <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
        Message from a client, reviewed
        <button type="button" onClick={() => setRun((r) => r + 1)} className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-ink-2 hover:bg-paper">
          <RotateCcw className="size-3.5" aria-hidden /> Replay
        </button>
      </div>
      <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="px-5 py-5 md:border-r md:border-pencil/25 md:pr-6">
          <p className="font-serif text-[19px] leading-[1.75] text-ink sm:text-[21px]">
            {pieces}
            <span className="caret-mark arrive ml-1 inline-block text-[1.1em]" style={{ animationDelay: `${missingDelay}ms` }} aria-hidden>
              ‸
            </span>
          </p>
          <div className="arrive mt-5 rounded-lg bg-cobalt-wash px-3.5 py-3" style={{ animationDelay: `${missingDelay + 500}ms` }}>
            <p className="text-xs font-semibold text-cobalt-deep">First question to send back</p>
            <p className="mt-1 text-[15px] leading-snug text-ink">Is 15 January the date the website must be live, or only the date of the launch event?</p>
          </div>
        </div>
        <ul className="space-y-1 border-t border-rule px-3 py-4 md:border-t-0" aria-label="Review notes">
          {DEMO.map((d, i) => (
            <li
              key={d.id}
              onMouseEnter={() => setActive(d.id)}
              onMouseLeave={() => setActive(null)}
              className={`arrive cursor-default rounded-lg px-2.5 py-2 transition-colors ${active === d.id ? "bg-paper" : ""}`}
              style={{ animationDelay: `${START_MS + i * STEP_MS + 160}ms` }}
            >
              <div className="flex items-center gap-2">
                <StatusChip status={d.status} compact />
                <span className="text-sm font-semibold leading-tight text-ink">{d.title}</span>
              </div>
              <p className="mt-0.5 pl-8 text-xs leading-snug text-ink-3">{d.detail}</p>
            </li>
          ))}
          <li className="arrive rounded-lg px-2.5 py-2" style={{ animationDelay: `${missingDelay}ms` }}>
            <div className="flex items-center gap-2">
              <StatusChip status="missing" compact />
              <span className="text-sm font-semibold leading-tight text-ink">Not mentioned at all</span>
            </div>
            <p className="mt-0.5 pl-8 text-xs leading-snug text-ink-3">Budget figure, hosting, who signs off.</p>
          </li>
        </ul>
      </div>
    </div>
  );
}

/* ------------------------------ Landing ------------------------------ */

export function Landing({ health }: { health: Health }) {
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const goToComposer = (sample?: string) => {
    if (sample !== undefined) setText(sample);
    document.getElementById("start")?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 450);
  };

  return (
    <>
      <section className="mx-auto grid max-w-7xl items-center gap-10 px-5 pb-20 pt-10 sm:pt-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14 lg:pb-28">
        <div className="arrive">
          <h1 className="text-[2.6rem] font-bold leading-[1.02] tracking-[-0.035em] text-ink sm:text-6xl lg:text-[4.1rem]">Every line of the brief, backed by the client’s own words.</h1>
          <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-ink-2">
            Paste a project request from chat or email. An AI agent sorts it into what the client confirmed, what is unclear and what is missing, quotes their exact words for each point, and drafts the questions to send back.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button variant="primary" className="px-5 py-3 text-base" onClick={() => goToComposer()}>
              <Wand2 className="size-4" aria-hidden /> Review a request
            </Button>
            <Button className="px-5 py-3 text-base" onClick={() => goToComposer(BAKERY)}>
              Use the bakery example
            </Button>
          </div>
          <p className="mt-6 flex items-center gap-1.5 text-sm text-ink-3">
            <Lock className="size-3.5" aria-hidden /> No sign-up. Drafts stay in your browser.
          </p>
        </div>
        <ProofSheet />
      </section>

      <section id="how" className="scroll-mt-20 border-y border-rule bg-sheet">
        <div className="mx-auto max-w-7xl px-5 py-20">
          <h2 className="max-w-2xl text-3xl font-bold tracking-[-0.025em] sm:text-4xl">From a vague message to questions you can send, in under a minute.</h2>
          <ol className="mt-12 grid gap-10 md:grid-cols-3 md:gap-8">
            {[
              ["Paste the request", "Emails, phone numbers and links are masked in your browser before anything is analysed. Pick a project type or let BriefReady detect it."],
              ["The agent checks its own work", "Every quote is matched against your text, character for character. A second model challenges each confirmed point. Anything it can’t prove is demoted, never kept as fact."],
              ["You edit and send", "Review the board, adjust the ten-section brief and checklist, then copy up to seven questions ranked by their impact on scope, cost and timeline."],
            ].map(([title, body], i) => (
              <li key={title} className="relative pt-12">
                <span className="absolute left-0 top-0 font-serif text-5xl italic leading-none text-cobalt" aria-hidden>
                  {i + 1}
                </span>
                <h3 className="text-lg font-semibold">{title}</h3>
                <p className="mt-2 max-w-sm leading-relaxed text-ink-2">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="rules" className="mx-auto max-w-7xl scroll-mt-20 px-5 py-20">
        <h2 className="max-w-2xl text-3xl font-bold tracking-[-0.025em] sm:text-4xl">Three rules the agent cannot break.</h2>
        <p className="mt-3 max-w-2xl leading-relaxed text-ink-2">They are enforced by the tools the agent has to use, not by asking it nicely in a prompt.</p>
        <dl className="mt-10 divide-y divide-rule border-y border-rule">
          <Rule name="Nothing invented" body="A point can only be recorded with a quote that exists in the request. Quotes that don’t match are rejected, and dates or numbers in a claim must appear in its quote.">
            <span className="font-medium text-pencil">Rejected:</span> “deadline is the 15th” was not found in the request
          </Rule>
          <Rule name="Nothing dropped" body="Every sentence is linked to a point or marked as not a requirement. The coverage meter shows anything the review skipped.">
            <span className="flex w-full items-center gap-3">
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-paper"><span className="block h-full w-full rounded-full bg-cobalt" /></span>
              7 of 7 sentences
            </span>
          </Rule>
          <Rule name="You decide" body="Everything is editable, and each field says where it came from, so you always know what the client actually said.">
            <span className="flex flex-wrap gap-1.5">
              <span className="rounded-md bg-paper px-1.5 py-0.5">Request</span>
              <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-sky-800">Client reply</span>
              <span className="rounded-md bg-violet-50 px-1.5 py-0.5 text-violet-800">Added by you</span>
            </span>
          </Rule>
        </dl>
      </section>

      <section id="start" className="scroll-mt-16 bg-ink py-20 text-white">
        <div className="mx-auto max-w-4xl px-5">
          <h2 className="text-3xl font-bold tracking-[-0.025em] sm:text-4xl">Paste a request.</h2>
          <p className="mt-3 max-w-2xl leading-relaxed text-white/70">Vague words light up as you type. Press Review to run the full check.</p>
          <div className="mt-8">
            <Composer health={health} text={text} setText={setText} inputRef={inputRef} />
          </div>
        </div>
      </section>
    </>
  );
}

function Rule({ name, body, children }: { name: string; body: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 py-7 md:grid-cols-[16rem_minmax(0,1fr)_minmax(0,20rem)] md:items-center md:gap-8">
      <dt className="text-2xl font-semibold tracking-[-0.02em]">{name}</dt>
      <dd className="max-w-xl leading-relaxed text-ink-2">{body}</dd>
      <dd className="flex items-center rounded-lg bg-sheet px-3 py-2.5 text-sm text-ink-2 ring-1 ring-rule">{children}</dd>
    </div>
  );
}

/* ------------------------------ Composer ------------------------------ */

function Composer({ health, text, setText, inputRef }: { health: Health; text: string; setText: (t: string) => void; inputRef: React.RefObject<HTMLTextAreaElement | null> }) {
  const [typeChoice, setTypeChoice] = useState<ProjectType | "auto">("auto");
  const [busy, setBusy] = useState(false);
  const layerRef = useRef<HTMLDivElement>(null);
  const add = useStore((s) => s.add);
  const { analyse } = useAgentRun();
  const mask = useMemo(() => maskText(text), [text]);
  const hints = useMemo(() => scanText(mask.masked).filter((h) => !h.weak && (h.kind === "vague" || h.kind === "relative_date")), [mask.masked]);
  const maskedCount = mask.entries.length;
  const tooLong = text.length > MAX_REQUEST_CHARS;
  const limited = health === "unconfigured" || health === "unreachable" || health === "offline";

  const layer = useMemo(() => {
    const out: React.ReactNode[] = [];
    let cur = 0;
    const ranges = hints.map((h) => maskedRangeToOriginal(h.start, h.end, mask.entries)).sort((a, b) => a.start - b.start);
    for (const r of ranges) {
      if (r.start < cur) continue;
      out.push(text.slice(cur, r.start));
      out.push(
        <mark key={r.start} className="hl hl-yellow hl-sweep text-transparent" style={{ padding: 0, margin: 0 }}>
          {text.slice(r.start, r.end)}
        </mark>,
      );
      cur = r.end;
    }
    out.push(text.slice(cur) + "\n ");
    return out;
  }, [hints, mask.entries, text]);

  async function start() {
    const t = text.trim();
    if (!t || tooLong || busy) return;
    setBusy(true);
    const m = maskText(t);
    const type = typeChoice === "auto" ? detectProjectType(m.masked) : typeChoice;
    const hash = await hashText(`${typeChoice}|${m.masked}`);
    const drafts = useStore.getState().drafts;
    const cached = Object.values(drafts).find((d) => d.hash === hash && d.run.status === "done");
    setBusy(false);
    if (cached && confirm("You reviewed this exact request before. Open the saved review instead of running it again?")) {
      useStore.getState().open(cached.id);
      window.scrollTo({ top: 0 });
      return;
    }
    const d: Draft = {
      id: newId(), hash, title: t.replace(/\s+/g, " ").slice(0, 48) + (t.length > 48 ? "…" : ""), createdAt: Date.now(), updatedAt: Date.now(),
      original: t, masked: m.masked, maskEntries: m.entries, typeChoice, type, sentences: segmentSentences(m.masked), points: [], questions: [], coverage: null, trace: [],
      run: { mode: "agent", status: "idle", limit: null, filledByRules: false, stats: null, message: null }, overrides: {}, checked: {}, reply: null, replies: [],
    };
    add(d);
    window.scrollTo({ top: 0 });
    void analyse(d, { agent: health !== "unconfigured" });
  }

  const fieldText = "font-serif text-[17px] leading-[1.7] p-5";
  return (
    <div className="space-y-5">
      {limited && (
        <Banner tone="warn">
          <strong>Limited mode.</strong> The AI agent isn’t available right now, so reviews use the built-in rule engine only. Results are more cautious and there is no agent trace.
        </Banner>
      )}
      <div className="sheet overflow-hidden rounded-md text-ink">
        <div className="relative">
          <div ref={layerRef} aria-hidden className={`composer-layer pointer-events-none absolute inset-0 overflow-hidden text-transparent ${fieldText}`}>
            {layer}
          </div>
          <label htmlFor="request" className="sr-only">Client request</label>
          <textarea
            id="request"
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onScroll={(e) => {
              if (layerRef.current) layerRef.current.scrollTop = e.currentTarget.scrollTop;
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void start();
            }}
            rows={8}
            spellCheck={false}
            placeholder="“Hi, we need a modern website for our clinic, nothing too fancy. Can it be ready soon?”"
            className={`composer-layer relative block min-h-52 w-full resize-y border-0 bg-transparent text-ink caret-cobalt placeholder:italic placeholder:text-ink-3/70 focus:outline-none ${fieldText}`}
            aria-describedby="request-meta"
          />
        </div>
        <div id="request-meta" className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-rule bg-paper/60 px-5 py-2.5 text-xs text-ink-3">
          <span className={tooLong ? "font-semibold text-pencil" : ""}>
            {text.length.toLocaleString()} of {MAX_REQUEST_CHARS.toLocaleString()} characters{tooLong ? ". Trim the request; nothing is cut silently." : ""}
          </span>
          {text.trim() && (
            <span>
              {hints.length === 0 ? "No vague words spotted yet" : `${hints.length} vague ${hints.length === 1 ? "word" : "words"} spotted`}
            </span>
          )}
          {maskedCount > 0 && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Lock className="size-3" aria-hidden />
              {maskedCount} contact {maskedCount === 1 ? "detail" : "details"} will be masked
            </span>
          )}
          <span className="ml-auto hidden sm:inline">Ctrl + Enter to review</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 px-5 py-4">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            Project type
            <select value={typeChoice} onChange={(e) => setTypeChoice(e.target.value as ProjectType | "auto")} className="rounded-lg border border-rule bg-sheet px-2.5 py-1.5 text-sm text-ink">
              <option value="auto">Detect automatically{text.trim() ? ` (${PROJECT_TYPE_LABELS[detectProjectType(mask.masked)]})` : ""}</option>
              {PROJECT_TYPES.map((t) => (
                <option key={t} value={t}>{PROJECT_TYPE_LABELS[t]}</option>
              ))}
            </select>
          </label>
          <Button variant="primary" className="ml-auto px-5 py-2.5 text-base" onClick={() => void start()} disabled={!text.trim() || tooLong || busy}>
            <Sparkles className="size-4" aria-hidden /> {limited ? "Review with rules" : "Review request"}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-white/60">Try a sample</span>
        {SAMPLES.map((s) => (
          <button key={s.id} type="button" onClick={() => setText(s.text)} className="rounded-full px-3 py-1.5 text-sm text-white/85 ring-1 ring-inset ring-white/20 transition-colors hover:bg-white/10 hover:text-white">
            {s.label}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-white/55">Names and street addresses can’t be detected reliably. Remove anything sensitive before you review.</p>
    </div>
  );
}
