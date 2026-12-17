/**
 * Golden-set evaluation.
 *
 *   npx tsx eval/run.ts --mode rules                       Safe Mode only (offline, no API)
 *   npx tsx eval/run.ts --endpoint https://<app>           live agent through the deployed API (throttled)
 *   npx tsx eval/run.ts --score eval/results/<file>.json   re-score a saved run against the labels
 *   npx tsx eval/run.ts --merge a.json,b.json              combine runs (later files replace errored entries) and score
 *
 * Metrics that need no human labels (quote fidelity, unverified Confirmed items,
 * finish rate, rounds, speed) are always computed. Metrics that need labels
 * (vague-term recall, missing-decision recall, over-flagging) are computed only
 * from eval/labels/<labeller>.json files filled in by team members, never invented.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { maskText } from "@/core/privacy/mask";
import { safeModeReview } from "@/core/safe-mode";
import type { Point, ProjectType, Question } from "@/core/schemas";

const DIR = "eval";
interface Req { id: string; type: ProjectType; text: string }
interface Output { id: string; type: ProjectType; masked: string; points: Point[]; questions: Question[]; finished: boolean | null; limit: string | null; rounds: number | null; ms: number; error?: string }
interface Label { vague: string[]; missing: string[]; confirmed: string[] }

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runLive(endpoint: string, r: Req, masked: string): Promise<Output> {
  const t0 = Date.now();
  const res = await fetch(`${endpoint.replace(/\/$/, "")}/api/agent`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: new URL(endpoint).origin },
    body: JSON.stringify({ text: masked, projectType: r.type }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok || !res.body) return { id: r.id, type: r.type, masked, points: [], questions: [], finished: null, limit: null, rounds: null, ms: Date.now() - t0, error: `HTTP ${res.status}` };
  const text = await res.text();
  const points = new Map<string, Point>();
  const questions = new Map<string, Question>();
  let done: { finished: boolean; limit: string | null; stats: { rounds: number } } | null = null;
  for (const block of text.split("\n\n")) {
    const data = block.split("\n").find((l) => l.startsWith("data: "));
    if (!data) continue;
    const e = JSON.parse(data.slice(6));
    if (e.type === "point") points.set(e.point.id, e.point);
    else if (e.type === "point_removed") points.delete(e.id);
    else if (e.type === "question") questions.set(e.question.id, e.question);
    else if (e.type === "done") done = e;
  }
  return { id: r.id, type: r.type, masked, points: [...points.values()], questions: [...questions.values()], finished: done?.finished ?? null, limit: done?.limit ?? null, rounds: done?.stats.rounds ?? null, ms: Date.now() - t0, error: done ? undefined : "no done event" };
}

function runRules(r: Req, masked: string): Output {
  const t0 = Date.now();
  const out = safeModeReview(masked, r.type);
  return { id: r.id, type: r.type, masked, points: out.points, questions: out.questions, finished: null, limit: null, rounds: null, ms: Date.now() - t0 };
}

const pct = (a: number, b: number) => (b === 0 ? "n/a" : `${((100 * a) / b).toFixed(1)}%`);
const median = (xs: number[]) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]!; };
const p90 = (xs: number[]) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.ceil(0.9 * s.length) - 1]!; };

function score(outputs: Output[], mode: string): string {
  const lines: string[] = [`# Evaluation report (${mode})`, "", `Requests: ${outputs.length} · errors: ${outputs.filter((o) => o.error).length}`, ""];
  // Label-free metrics.
  let quoted = 0, exact = 0, confirmed = 0, confirmedUnverified = 0;
  for (const o of outputs) for (const p of o.points) {
    if (p.status === "missing" || !p.quote) continue;
    quoted++;
    const ok = p.spans.length > 0 && p.quote.length > 0 && p.quote === o.masked.slice(p.spans[0]!.start, p.spans[0]!.end);
    if (ok) exact++;
    if (p.status === "confirmed") { confirmed++; if (!ok) confirmedUnverified++; }
  }
  const ran = outputs.filter((o) => o.finished !== null);
  lines.push("## Without labels", "", "| Metric | Result | Target |", "|---|---|---|");
  lines.push(`| Quote fidelity (quotes that are exact spans) | ${pct(exact, quoted)} (${exact}/${quoted}) | 100% |`);
  lines.push(`| Confirmed items without a verified span | ${confirmedUnverified} of ${confirmed} | 0 |`);
  if (ran.length) {
    lines.push(`| Agent finish rate | ${pct(ran.filter((o) => o.finished).length, ran.length)} | ≥95% |`);
    lines.push(`| Tool rounds per run (median / max) | ${median(ran.map((o) => o.rounds ?? 0))} / ${Math.max(...ran.map((o) => o.rounds ?? 0))} | median ≤7, cap 10 |`);
    lines.push(`| Full run time (median / p90) | ${(median(ran.map((o) => o.ms)) / 1000).toFixed(1)} s / ${(p90(ran.map((o) => o.ms)) / 1000).toFixed(1)} s | <45 s |`);
    const limits = ran.filter((o) => !o.finished).map((o) => o.limit ?? "?");
    if (limits.length) lines.push(`| Runs that hit a limit | ${limits.length} (${[...new Set(limits)].map((l) => `${l}: ${limits.filter((x) => x === l).length}`).join(", ")}) | — |`);
  }
  lines.push("");

  // Label metrics, per labeller.
  const labelDir = join(DIR, "labels");
  const files = existsSync(labelDir) ? readdirSync(labelDir).filter((f) => f.endsWith(".json") && !f.startsWith("TEMPLATE")) : [];
  if (!files.length) {
    lines.push("## With labels", "", "No label files yet (eval/labels/<name>.json). Vague-term recall, missing-decision recall and over-flagging are not reported until team members label the set.");
    return lines.join("\n");
  }
  lines.push("## With labels", "", "| Labeller | Labelled | Vague-term recall (≥90%) | Missing-decision recall (≥85%) | Over-flagging (≤10%) |", "|---|---|---|---|---|");
  for (const f of files) {
    const labels = JSON.parse(readFileSync(join(labelDir, f), "utf8")) as Record<string, Label & { done?: boolean }>;
    let vHit = 0, vAll = 0, mHit = 0, mAll = 0, flagged = 0, over = 0, n = 0;
    for (const o of outputs) {
      const l = labels[o.id];
      if (!l || !l.done) continue;
      n++;
      const unclearQuotes = o.points.filter((p) => p.status === "unclear").map((p) => (p.quote ?? "").toLowerCase());
      for (const v of l.vague) { vAll++; if (unclearQuotes.some((q) => q.includes(v.toLowerCase()))) vHit++; }
      const missing = new Set(o.points.filter((p) => p.status === "missing").map((p) => p.decisionId));
      for (const m of l.missing) { mAll++; if (missing.has(m)) mHit++; }
      const conf = new Set(l.confirmed);
      for (const p of o.points) if (p.status !== "confirmed") { flagged++; if (conf.has(p.decisionId)) over++; }
    }
    lines.push(`| ${f.replace(".json", "")} | ${n} | ${pct(vHit, vAll)} | ${pct(mHit, mAll)} | ${pct(over, flagged)} |`);
  }
  return lines.join("\n");
}

async function main() {
  const scoreFile = opt("--score");
  if (scoreFile) {
    const saved = JSON.parse(readFileSync(scoreFile, "utf8")) as { mode: string; outputs: Output[] };
    console.log(score(saved.outputs, saved.mode));
    return;
  }
  const merge = opt("--merge");
  if (merge) {
    const byId = new Map<string, Output>();
    let mode = "agent";
    for (const f of merge.split(",")) {
      const saved = JSON.parse(readFileSync(f, "utf8")) as { mode: string; outputs: Output[] };
      mode = saved.mode;
      for (const o of saved.outputs) if (!o.error || !byId.has(o.id)) byId.set(o.id, o);
    }
    const order = (JSON.parse(readFileSync(join(DIR, "requests.json"), "utf8")) as Req[]).map((r) => r.id);
    const outputs = order.map((id) => byId.get(id)).filter((o): o is Output => !!o);
    const file = join(DIR, "results", `${mode}-merged.json`);
    writeFileSync(file, JSON.stringify({ mode, at: new Date().toISOString(), merged: merge.split(","), outputs }, null, 1));
    const report = score(outputs, `${mode}, merged from ${merge.split(",").length} files`);
    writeFileSync(file.replace(/\.json$/, ".md"), report);
    console.log(report);
    return;
  }
  const endpoint = opt("--endpoint");
  const mode = endpoint ? "agent" : "rules";
  const gap = Number(opt("--gap") ?? 55) * 1000; // per-IP limit on the API is 12 runs / 10 min
  const only = opt("--only")?.split(",");
  const reqs = (JSON.parse(readFileSync(join(DIR, "requests.json"), "utf8")) as Req[]).filter((r) => !only || only.includes(r.id));
  const outputs: Output[] = [];
  for (const [i, r] of reqs.entries()) {
    const masked = maskText(r.text).masked;
    const o = endpoint ? await runLive(endpoint, r, masked).catch((e: Error) => ({ id: r.id, type: r.type, masked, points: [], questions: [], finished: null, limit: null, rounds: null, ms: 0, error: e.name })) : runRules(r, masked);
    outputs.push(o);
    console.error(`${r.id} ${o.error ?? `finished=${o.finished} rounds=${o.rounds} ${(o.ms / 1000).toFixed(1)}s points=${o.points.length} questions=${o.questions.length}`}`);
    if (endpoint && i < reqs.length - 1) await sleep(gap);
  }
  mkdirSync(join(DIR, "results"), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const file = join(DIR, "results", `${mode}-${stamp}.json`);
  writeFileSync(file, JSON.stringify({ mode, at: new Date().toISOString(), outputs }, null, 1));
  const report = score(outputs, mode);
  writeFileSync(file.replace(/\.json$/, ".md"), report);
  console.log(report);
  console.error(`Saved ${file}`);
}

main();
