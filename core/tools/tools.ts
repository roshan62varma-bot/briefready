/**
 * The agent's six tools. Honesty is enforced here, not in the prompt:
 * every write goes through a tool that verifies it.
 *
 *   load_catalogue · record_point · challenge_points · check_coverage · draft_question · finish_review
 */
import { defineTool } from "../agent/llm";
import { z } from "zod";
import { decisionsFor, getDecision } from "../catalogue/catalogue";
import { buildMissingPoints, computeCoverage } from "../coverage";
import { checkQuestion, openDecisionIds } from "../questions";
import { isEventDateOnly, runGate } from "../verifier/gate";
import { findQuote } from "../verifier/quote";
import { sentencesOverlapping } from "../text/segment";
import { PROJECT_TYPES, REASON_CODES, type Point } from "../schemas";
import { spanKey, type RunContext } from "../agent/context";
import type { Skeptic } from "../agent/skeptic";

const json = (v: unknown) => JSON.stringify(v);
const clip = (s: string, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function allPoints(ctx: RunContext): Point[] {
  return [...ctx.points.values()];
}

/** Points that count for coverage/missing: agent points plus, in reply mode, the existing brief. */
function openDecisions(ctx: RunContext): string[] {
  if (ctx.sourceKind === "request") {
    const pts = allPoints(ctx);
    return openDecisionIds([...pts, ...buildMissingPoints(ctx.type, pts)]);
  }
  const resolved = new Set(allPoints(ctx).filter((p) => p.status === "confirmed").map((p) => p.decisionId));
  const stillOpen = new Set(ctx.existing.filter((p) => p.status !== "confirmed").map((p) => p.decisionId));
  for (const p of allPoints(ctx)) if (p.status === "unclear") stillOpen.add(p.decisionId);
  return [...stillOpen].filter((d) => !resolved.has(d) || allPoints(ctx).some((p) => p.decisionId === d && p.status === "unclear"));
}

function needsQuestion(ctx: RunContext): string[] {
  return openDecisions(ctx).filter((id) => {
    const d = getDecision(id);
    return d && d.criticality !== "medium" && !ctx.questions.has(`q:${id}`);
  });
}

function emitMissing(ctx: RunContext) {
  if (ctx.sourceKind !== "request") return;
  const missing = buildMissingPoints(ctx.type, allPoints(ctx));
  const now = new Set(missing.map((m) => m.id));
  for (const id of ctx.emittedMissing) if (!now.has(id)) ctx.emit({ type: "point_removed", id });
  for (const m of missing) if (!ctx.emittedMissing.has(m.id)) ctx.emit({ type: "point", point: m });
  ctx.emittedMissing = now;
}

/** Wrap a tool so every call and result appears in the live trace. */
function traced<T>(ctx: RunContext, name: string, summarize: (input: T) => string, fn: (input: T) => Promise<{ ok: boolean; verdict: "accepted" | "demoted" | "rejected" | "ok" | "error" | "open" | "passed"; summary: string; body: unknown }>) {
  return async (input: T) => {
    const id = `${name}-${ctx.round}-${ctx.nextId++}`;
    ctx.emit({ type: "tool_call", round: ctx.round, id, name, summary: clip(summarize(input), 400) });
    try {
      const r = await fn(input);
      ctx.emit({ type: "tool_result", round: ctx.round, id, name, ok: r.ok, verdict: r.verdict, summary: clip(r.summary, 600) });
      return json(r.body);
    } catch (err) {
      const message = err instanceof Error ? err.message : "tool failed";
      ctx.emit({ type: "tool_result", round: ctx.round, id, name, ok: false, verdict: "error", summary: clip(message) });
      return json({ error: message });
    }
  };
}

export function createTools(ctx: RunContext, skeptic: Skeptic, signal: AbortSignal) {
  const requireCatalogue = () => {
    if (!ctx.catalogueLoaded) throw new Error("Call load_catalogue first.");
  };

  const load_catalogue = defineTool({
    name: "load_catalogue",
    description: "Load the closed list of decisions this project type must settle. Call this first, once. Read-only.",
    inputSchema: z.strictObject({ project_type: z.enum(PROJECT_TYPES).describe("Project type you judge from the text. Use the user's choice if one was given.") }),
    run: traced(ctx, "load_catalogue", (i) => i.project_type, async (input) => {
      if (!ctx.catalogueLoaded && !ctx.existing.length) ctx.type = input.project_type;
      ctx.catalogueLoaded = true;
      const decisions = decisionsFor(ctx.type);
      ctx.emit({ type: "plan", projectType: ctx.type, sentences: ctx.sentences.length, decisions: decisions.length, note: null });
      return {
        ok: true,
        verdict: "ok",
        summary: `${ctx.type}: ${decisions.length} decisions · ${ctx.sentences.length} sentences to account for`,
        body: {
          project_type: ctx.type,
          decisions: decisions.map((d) => ({ id: d.id, label: d.label, criticality: d.criticality, evidence: d.evidence })),
          reason_codes: REASON_CODES,
          ...(ctx.sourceKind === "reply" ? { current_brief: ctx.existing } : {}),
        },
      };
    }),
  });

  const record_point = defineTool({
    name: "record_point",
    description:
      "The ONLY way to add a point. Give the decision id, status (confirmed or unclear), a short claim, and the client's exact words as quote. The tool verifies the quote against the text and runs the confirmation gate. Returns accepted, demoted (stored as unclear) or rejected (not stored — fix it and call again). Use replace_id to correct a point you already recorded.",
    inputSchema: z.strictObject({
      decision_id: z.string().describe("A decision id from load_catalogue."),
      status: z.enum(["confirmed", "unclear"]),
      claim: z.string().describe("Short neutral claim using only facts in the quote, e.g. 'Page: menu page'."),
      quote: z.string().describe("The client's exact words, copied character for character from ONE continuous span."),
      reason: z.enum(REASON_CODES).nullable().describe("Required for unclear; null for confirmed."),
      second_quote: z.string().nullable().describe("Only for CONFLICT: the other contradicting statement. Otherwise null."),
      replace_id: z.string().nullable().describe("Id of a point to replace (self-correction). Otherwise null."),
    }),
    run: traced(ctx, "record_point", (i) => `${i.status} · ${i.decision_id} · “${i.quote}”`, async (input) => {
      requireCatalogue();
      const allowed = decisionsFor(ctx.type);
      if (!allowed.some((d) => d.id === input.decision_id)) {
        return { ok: false, verdict: "rejected", summary: `unknown decision ${input.decision_id}`, body: { verdict: "rejected", message: `Unknown decision_id. Use one of: ${allowed.map((d) => d.id).join(", ")}.` } };
      }
      if (input.replace_id && !ctx.points.has(input.replace_id)) {
        return { ok: false, verdict: "rejected", summary: `no point ${input.replace_id}`, body: { verdict: "rejected", message: `replace_id ${input.replace_id} does not exist.` } };
      }
      const match = findQuote(ctx.source, input.quote);
      if (!match.ok) {
        ctx.stats.quotesRejected++;
        ctx.pendingFix.add(input.decision_id);
        return {
          ok: false,
          verdict: "rejected",
          summary: `quote not in the ${ctx.sourceKind}: “${clip(input.quote, 80)}” (${match.reason})`,
          body: { verdict: "rejected", message: `Your quote is not in the ${ctx.sourceKind} (${match.reason}). Re-read the sentence and copy the exact words from one continuous span.` },
        };
      }
      const spans = [{ start: match.start, end: match.end }];
      if (input.second_quote) {
        const m2 = findQuote(ctx.source, input.second_quote);
        if (!m2.ok) {
          ctx.stats.quotesRejected++;
          return { ok: false, verdict: "rejected", summary: "second quote not found", body: { verdict: "rejected", message: "second_quote is not in the text. Copy it exactly." } };
        }
        spans.push({ start: m2.start, end: m2.end });
      }
      const quoteText = ctx.source.slice(match.start, match.end);
      if (input.status === "confirmed" && [...ctx.skepticDemoted].some((k) => k === spanKey(spans[0]!))) {
        return { ok: false, verdict: "rejected", summary: "skeptic objection stands", body: { verdict: "rejected", message: "The skeptic found this point inferred. It cannot be re-confirmed; leave it Unclear (IMPLIED) and ask the client." } };
      }
      const isConflict = spans.length === 2;
      const gate = runGate({ status: isConflict ? "unclear" : input.status, claim: input.claim, quoteText: isConflict ? `${quoteText} ${ctx.source.slice(spans[1]!.start, spans[1]!.end)}` : quoteText, reason: isConflict ? "CONFLICT" : input.reason });
      if (gate.verdict === "rejected") {
        ctx.pendingFix.add(input.decision_id);
        return { ok: false, verdict: "rejected", summary: gate.message, body: { verdict: "rejected", message: gate.message } };
      }
      ctx.stats.quotesVerified += spans.length;
      if (ctx.pendingFix.delete(input.decision_id)) ctx.stats.quotesFixed++;
      // An event date is not a deadline: enforced here so it never depends on the skeptic.
      const sentence = sentencesOverlapping(ctx.sentences, spans[0]!.start, spans[0]!.end).map((i) => ctx.sentences.find((s) => s.index === i)).map((s) => (s ? ctx.source.slice(s.start, s.end) : "")).join(" ");
      if (input.decision_id === "deadline" && gate.status === "confirmed" && isEventDateOnly(quoteText, sentence)) {
        gate.verdict = "demoted";
        gate.status = "unclear";
        gate.reason = "IMPLIED";
        gate.message = "Demoted to Unclear (IMPLIED): this is the date of an event, not a stated delivery deadline. Ask the client when the work must be ready.";
      }
      if (gate.verdict === "demoted") ctx.stats.pointsDemoted++;

      const sameSpan = [...ctx.points.values()].find((p) => p.decisionId === input.decision_id && p.spans.map(spanKey).join() === spans.map(spanKey).join());
      const id = input.replace_id ?? sameSpan?.id ?? `${ctx.sourceKind === "reply" ? "rp" : "p"}${ctx.nextId++}`;
      const point: Point = {
        id,
        decisionId: input.decision_id,
        status: gate.status,
        claim: input.claim.slice(0, 300),
        quote: quoteText,
        spans,
        reason: gate.status === "unclear" ? gate.reason : null,
        note: null,
        source: ctx.sourceKind === "reply" ? "reply" : "request",
        origin: "agent",
        challenge: null,
        edited: false,
      };
      ctx.points.set(id, point);
      ctx.coverageChecked = false;
      ctx.emit({ type: "point", point });
      emitMissing(ctx);
      return {
        ok: true,
        verdict: gate.verdict,
        summary: `${gate.verdict} → ${point.status}${point.reason ? ` (${point.reason})` : ""} · ${id}${match.method !== "exact" ? ` · snapped (${match.method})` : ""}`,
        body: { verdict: gate.verdict, point_id: id, status: point.status, reason: point.reason, message: gate.message },
      };
    }),
  });

  const challenge_points = defineTool({
    name: "challenge_points",
    description: "Run the skeptic sub-agent over every Confirmed point not yet challenged. Points it finds inferred are demoted to Unclear (IMPLIED). You cannot overrule it.",
    inputSchema: z.strictObject({}),
    run: traced(ctx, "challenge_points", () => "skeptic reviews confirmed points", async () => {
      requireCatalogue();
      const pending = allPoints(ctx).filter((p) => p.status === "confirmed" && !p.challenge);
      if (pending.length === 0) return { ok: true, verdict: "ok", summary: "nothing to challenge", body: { message: "No unchallenged confirmed points." } };
      const items = pending.map((p) => ({
        id: p.id,
        claim: p.claim,
        quote: p.quote ?? "",
        sentence: ctx.sentences.filter((s) => sentencesOverlapping(ctx.sentences, p.spans[0]!.start, p.spans[0]!.end).includes(s.index)).map((s) => s.text).join(" "),
      }));
      let verdicts;
      try {
        verdicts = await skeptic(items, signal);
      } catch (err) {
        ctx.skepticFailures++;
        if (ctx.skepticFailures < 2) throw new Error(`Skeptic unavailable (${err instanceof Error ? err.message : "error"}). Try challenge_points once more.`);
        // Fail closed: a point nobody could challenge is not presented as confirmed.
        for (const p of pending) {
          const reason = "Skeptic unavailable, so this could not be double-checked — confirm with the client.";
          const next: Point = { ...p, status: "unclear", reason: "IMPLIED", note: reason, challenge: { verdict: "unavailable", reason } };
          ctx.skepticDemoted.add(spanKey(p.spans[0]!));
          ctx.stats.pointsDemoted++;
          ctx.points.set(p.id, next);
          ctx.emit({ type: "point", point: next });
        }
        ctx.coverageChecked = false;
        return { ok: false, verdict: "demoted", summary: `skeptic unavailable — ${pending.length} point(s) demoted to Unclear (fail closed)`, body: { message: "Skeptic unavailable; unchallenged points were demoted to Unclear (IMPLIED). Draft questions for them and continue." } };
      }
      const byId = new Map(verdicts.map((v) => [v.id, v]));
      const demoted: string[] = [];
      for (const p of pending) {
        const v = byId.get(p.id) ?? { verdict: "inferred" as const, reason: "No verdict returned; treated as inferred (conservative)." };
        ctx.stats.pointsChallenged++;
        let next: Point = { ...p, challenge: { verdict: v.verdict, reason: v.reason } };
        if (v.verdict === "inferred") {
          next = { ...next, status: "unclear", reason: "IMPLIED", note: v.reason };
          ctx.skepticDemoted.add(spanKey(p.spans[0]!));
          ctx.stats.pointsDemoted++;
          demoted.push(`${p.id} “${p.claim}”`);
        }
        ctx.points.set(p.id, next);
        ctx.emit({ type: "point", point: next });
      }
      ctx.coverageChecked = false;
      return {
        ok: true,
        verdict: demoted.length ? "demoted" : "passed",
        summary: demoted.length ? `${demoted.length} of ${pending.length} inferred → Unclear (IMPLIED): ${demoted.join(", ")}` : `all ${pending.length} confirmed points stated`,
        body: { challenged: pending.length, demoted, message: demoted.length ? "Demoted points are now Unclear (IMPLIED). Draft questions for them." : "All confirmed points are stated." },
      };
    }),
  });

  const check_coverage = defineTool({
    name: "check_coverage",
    description: "Check that every sentence is linked to a point or marked as carrying no requirement, and compute Missing decisions (by code). Mark greetings/thanks/pure context via no_requirement.",
    inputSchema: z.strictObject({
      no_requirement: z.array(z.strictObject({ sentence: z.number().int(), why: z.string() })).describe("Sentences that carry no requirement (greeting, thanks, sign-off). Empty array if none."),
    }),
    run: traced(ctx, "check_coverage", (i) => (i.no_requirement.length ? `mark ${i.no_requirement.map((n) => `S${n.sentence}`).join(", ")} as no requirement` : "check"), async (input) => {
      requireCatalogue();
      for (const n of input.no_requirement) if (n.sentence >= 0 && n.sentence < ctx.sentences.length) ctx.noRequirement.add(n.sentence);
      const pts = allPoints(ctx).map((p) => ({ ...p, source: "request" as const }));
      const cov = computeCoverage(ctx.sentences, pts, ctx.noRequirement);
      if (ctx.sourceKind === "request") ctx.emit({ type: "coverage", coverage: cov });
      emitMissing(ctx);
      ctx.coverageChecked = true;
      const missing = ctx.sourceKind === "request" ? buildMissingPoints(ctx.type, allPoints(ctx)).map((m) => ({ decision_id: m.decisionId, label: m.claim, criticality: getDecision(m.decisionId)?.criticality })) : [];
      const need = needsQuestion(ctx);
      return {
        ok: true,
        verdict: cov.unlinked.length ? "open" : "passed",
        summary: `${cov.total - cov.unlinked.length}/${cov.total} sentences accounted for · ${missing.length} decisions missing · ${need.length} open items need a question`,
        body: {
          unlinked_sentences: cov.unlinked.map((i) => ({ sentence: i, text: ctx.sentences[i]!.text })),
          missing_decisions: missing,
          open_decisions_without_question: need,
        },
      };
    }),
  });

  const draft_question = defineTool({
    name: "draft_question",
    description: "Add one plain, polite question for the client about an open decision. Must be a question, at most 35 words, and add no numbers, dates or contacts not in the text. One question per decision (calling again replaces it).",
    inputSchema: z.strictObject({
      decision_id: z.string(),
      question: z.string(),
      point_ids: z.array(z.string()).describe("Ids of the points this question resolves (may be empty for missing decisions)."),
    }),
    run: traced(ctx, "draft_question", (i) => `${i.decision_id}: ${i.question}`, async (input) => {
      requireCatalogue();
      const d = getDecision(input.decision_id);
      if (!d || !decisionsFor(ctx.type).some((x) => x.id === d.id)) throw new Error(`Unknown decision_id ${input.decision_id}.`);
      const check = checkQuestion(input.question, ctx.factsText);
      if (!check.ok) return { ok: false, verdict: "rejected", summary: check.message, body: { verdict: "rejected", message: check.message } };
      const unclear = allPoints(ctx).some((p) => p.decisionId === d.id && p.status === "unclear") || ctx.existing.some((p) => p.decisionId === d.id && p.status === "unclear");
      const q = { id: `q:${d.id}`, decisionId: d.id, text: input.question.trim(), criticality: d.criticality, pointIds: input.point_ids.filter((id) => ctx.points.has(id)).slice(0, 10), origin: "agent" as const, clientMentioned: unclear };
      ctx.questions.set(q.id, q);
      ctx.emit({ type: "question", question: q });
      return { ok: true, verdict: "accepted", summary: `question for ${d.id} passes the no-new-facts check`, body: { verdict: "accepted", question_id: q.id } };
    }),
  });

  const finish_review = defineTool({
    name: "finish_review",
    description: "Goal check. Call when you believe the review is complete. Ends the run only if every exit check passes; otherwise lists what is still open.",
    inputSchema: z.strictObject({}),
    run: traced(ctx, "finish_review", () => "goal check", async () => {
      requireCatalogue();
      const open: string[] = [];
      const cov = computeCoverage(ctx.sentences, allPoints(ctx).map((p) => ({ ...p, source: "request" as const })), ctx.noRequirement);
      if (cov.unlinked.length) open.push(`Sentences not accounted for: ${cov.unlinked.map((i) => `S${i}`).join(", ")} — link them with record_point or mark them in check_coverage.`);
      const unchallenged = allPoints(ctx).filter((p) => p.status === "confirmed" && !p.challenge);
      if (unchallenged.length) open.push(`${unchallenged.length} confirmed point(s) not challenged — call challenge_points.`);
      if (!ctx.coverageChecked) open.push("Points changed since the last check_coverage — call check_coverage.");
      const need = needsQuestion(ctx);
      if (need.length) open.push(`Critical/high open decisions without a question: ${need.join(", ")} — call draft_question for each.`);
      if (open.length) return { ok: false, verdict: "open", summary: `${open.length} exit check(s) open`, body: { passed: false, open } };
      ctx.finished = true;
      return { ok: true, verdict: "passed", summary: "all exit checks passed", body: { passed: true, message: "All exit checks passed. Stop now: reply with one short sentence and call no more tools." } };
    }),
  });

  return [load_catalogue, record_point, challenge_points, check_coverage, draft_question, finish_review];
}
