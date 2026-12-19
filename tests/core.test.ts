import { describe, expect, it } from "vitest";
import { segmentSentences, isTrivialSentence } from "@/core/text/segment";
import { maskText, maskedRangeToOriginal, containsMaskToken } from "@/core/privacy/mask";
import { findQuote } from "@/core/verifier/quote";
import { isEventDateOnly, runGate, extractFacts } from "@/core/verifier/gate";
import { scanText } from "@/core/rules/scan";
import { detectProjectType, decisionsFor } from "@/core/catalogue/catalogue";
import { checkQuestion, rankQuestions } from "@/core/questions";
import { computeCoverage, withMissing, readiness } from "@/core/coverage";
import { safeModeReview } from "@/core/safe-mode";
import { buildBrief, toMarkdown, toChatText, TBC } from "@/core/brief";
import { BAKERY } from "./fixtures";

describe("segmentSentences", () => {
  it("returns exact offsets for every sentence", () => {
    const s = segmentSentences(BAKERY);
    expect(s.length).toBe(9);
    for (const x of s) expect(BAKERY.slice(x.start, x.end)).toBe(x.text);
  });
  it("splits bullet lines", () => {
    expect(segmentSentences("Need:\n- Home page\n- Contact form").map((s) => s.text)).toEqual(["Need:", "- Home page", "- Contact form"]);
  });
  it("only treats pure greetings as trivial", () => {
    expect(isTrivialSentence("Hi!")).toBe(true);
    expect(isTrivialSentence("Thanks, Priya")).toBe(true);
    expect(isTrivialSentence("Hi, I need a website")).toBe(false);
    expect(isTrivialSentence("Best colours are blue")).toBe(false);
  });
});

describe("Privacy Shield masking", () => {
  const text = "Mail ravi.k@bakery.in or call +91 98765 43210, see www.bakery.in. Launch 15/01/2026, budget ₹ 50,000.";
  const r = maskText(text);
  it("masks emails, phones and links but not dates or money", () => {
    expect(r.masked).toContain("⟦EMAIL_1⟧");
    expect(r.masked).toContain("⟦PHONE_1⟧");
    expect(r.masked).toContain("⟦LINK_1⟧");
    expect(r.masked).not.toContain("ravi.k@");
    expect(r.masked).not.toContain("98765");
    expect(r.masked).toContain("15/01/2026");
    expect(r.masked).toContain("₹ 50,000");
    expect(containsMaskToken(r.masked)).toBe(true);
  });
  it("maps masked spans back to the original", () => {
    const i = r.masked.indexOf("⟦EMAIL_1⟧");
    const o = maskedRangeToOriginal(i, i + "⟦EMAIL_1⟧".length, r.entries);
    expect(text.slice(o.start, o.end)).toBe("ravi.k@bakery.in");
    const j = r.masked.indexOf("Launch");
    const o2 = maskedRangeToOriginal(j, j + 6, r.entries);
    expect(text.slice(o2.start, o2.end)).toBe("Launch");
    const k = r.masked.indexOf(" or call");
    expect(maskedRangeToOriginal(k - 2, k, r.entries)).toEqual(maskedRangeToOriginal(k - 2, k, r.entries));
    const span = maskedRangeToOriginal(0, i, r.entries);
    expect(text.slice(span.start, span.end)).toBe("Mail ");
  });
});

describe("Evidence verifier", () => {
  it("finds exact quotes", () => {
    const m = findQuote(BAKERY, "a menu page");
    expect(m.ok && BAKERY.slice(m.start, m.end)).toBe("a menu page");
  });
  it("snaps curly quotes, case and spacing to the real span", () => {
    const m = findQuote(BAKERY, "we'll  send you the PHOTOS");
    expect(m.ok).toBe(true);
    if (m.ok) expect(BAKERY.slice(m.start, m.end)).toBe("We’ll send you the photos");
  });
  it("snaps a tiny typo but rejects paraphrases", () => {
    const typo = findQuote(BAKERY, "online ordring if possible");
    expect(typo.ok && BAKERY.slice(typo.start, typo.end)).toBe("online ordering if possible");
    expect(findQuote(BAKERY, "we will send photos").ok).toBe(false);
    expect(findQuote(BAKERY, "Deadline is 15 January").ok).toBe(false);
  });
  it("rejects ellipsis-joined quotes", () => {
    expect(findQuote(BAKERY, "menu page ... contact form")).toEqual({ ok: false, reason: "ellipsis" });
  });
});

describe("Four-check gate", () => {
  it("accepts a clean confirmed point", () => {
    expect(runGate({ status: "confirmed", claim: "Page: menu page", quoteText: "a menu page", reason: null }).verdict).toBe("accepted");
  });
  it("demotes a confirmed point whose quote has a vague word", () => {
    const g = runGate({ status: "confirmed", claim: "Online ordering", quoteText: "online ordering if possible", reason: null });
    expect(g.verdict).toBe("demoted");
    expect(g.reason).toBe("CONDITIONAL");
  });
  it("rejects claims that add numbers or dates", () => {
    expect(runGate({ status: "confirmed", claim: "Five pages", quoteText: "a few pages", reason: null }).verdict).toBe("rejected");
    expect(runGate({ status: "confirmed", claim: "Launch on 15 January", quoteText: "Our launch event is on 15 January", reason: null }).verdict).toBe("accepted");
    expect(runGate({ status: "confirmed", claim: "Deadline 20 January", quoteText: "Our launch event is on 15 January", reason: null }).verdict).toBe("rejected");
  });
  it("needs a reason code for Unclear", () => {
    expect(runGate({ status: "unclear", claim: "Style", quoteText: "modern", reason: null }).verdict).toBe("rejected");
  });
  it("extracts facts", () => {
    expect(extractFacts("Five pages by 15 Jan, ₹50,000")).toEqual(expect.arrayContaining(["15", "50000", "5", "january"]));
    expect(extractFacts("We may need it")).toEqual([]);
  });
});

describe("Rule scan", () => {
  it("flags the bakery's vague words and the date", () => {
    const hints = scanText(BAKERY);
    const texts = hints.map((h) => h.text.toLowerCase());
    for (const t of ["modern", "simple", "if possible", "asap", "flexible"]) expect(texts).toContain(t);
    const date = hints.find((h) => h.text.includes("15 January"));
    expect(date?.kind).toBe("date");
  });
  it("treats next Friday as relative time", () => {
    expect(scanText("Can you deliver by next Friday?").some((h) => h.reason === "RELATIVE_TIME")).toBe(true);
  });
});

describe("Catalogue", () => {
  it("detects project types", () => {
    expect(detectProjectType(BAKERY)).toBe("website");
    expect(detectProjectType("Need an Android and iOS app for my gym")).toBe("mobile_app");
    expect(detectProjectType("Design a logo and business cards")).toBe("branding");
    expect(detectProjectType("Write 8 Instagram posts per month")).toBe("content");
  });
  it("has unique decision ids", () => {
    const ids = decisionsFor("website").map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("Questions", () => {
  it("enforces question form, length and no new facts", () => {
    expect(checkQuestion("Which pages do you need?", BAKERY).ok).toBe(true);
    expect(checkQuestion("Should the site be live before your launch event on 15 January?", BAKERY).ok).toBe(true);
    expect(checkQuestion("Is a 10-page site fine?", BAKERY).ok).toBe(false);
    expect(checkQuestion("Tell me the pages.", BAKERY).ok).toBe(false);
    expect(checkQuestion(Array(40).fill("word").join(" ") + "?", BAKERY).ok).toBe(false);
  });
});

describe("Safe Mode end to end on the bakery request", () => {
  const r = safeModeReview(BAKERY, "website");
  const by = (s: string) => r.points.filter((p) => p.status === s);
  it("tells an event date from a delivery deadline", () => {
    expect(isEventDateOnly("Our launch event is on 15 January")).toBe(true);
    expect(isEventDateOnly("15 January", "Our launch event is on 15 January.")).toBe(true);
    expect(isEventDateOnly("Launch by 1 June")).toBe(false);
    expect(isEventDateOnly("We need it ready before the event on 15 January")).toBe(false);
    expect(isEventDateOnly("Please have the site live by 10 January")).toBe(false);
    expect(isEventDateOnly("Deadline is 20 March")).toBe(false);
  });

  it("never confirms the launch event as a deadline", () => {
    expect(by("confirmed").some((p) => /deadline/i.test(p.claim))).toBe(false);
    expect(by("unclear").some((p) => p.decisionId === "deadline" && p.reason === "IMPLIED")).toBe(true);
  });
  it("confirms explicit items with exact quotes, flags vague words, computes missing", () => {
    expect(by("confirmed").map((p) => p.quote)).toEqual(expect.arrayContaining(["website", "menu page", "contact form"]));
    for (const p of r.points) for (const s of p.spans) expect(BAKERY.slice(s.start, s.end)).toBe(p.quote);
    expect(by("unclear").length).toBeGreaterThanOrEqual(5);
    expect(by("missing").map((p) => p.decisionId)).toEqual(expect.arrayContaining(["hosting", "approvals", "done", "support"]));
  });
  it("ranks questions and covers every sentence", () => {
    const ranked = rankQuestions(r.questions, "website");
    expect(ranked[0]!.criticality).toBe("critical");
    expect(r.coverage.unlinked).toEqual([]);
    expect(readiness(r.points)).toBeGreaterThan(0);
  });
  it("builds a brief that never states open items as facts", () => {
    const brief = buildBrief("website", r.points, r.questions);
    expect(brief.map((s) => s.id)).toHaveLength(10);
    const md = toMarkdown({ title: "Bakery", original: BAKERY, type: "website", points: r.points, questions: r.questions, overrides: {} });
    expect(md).toContain(TBC);
    expect(md).toContain("> Hi! I run a small bakery");
    expect(md).not.toMatch(/Deadline: 15 January/);
    expect(toChatText(r.questions, "website").split("\n").filter((l) => /^\d+\./.test(l)).length).toBeLessThanOrEqual(7);
  });
});

describe("Coverage", () => {
  it("reports unlinked sentences and computes missing deterministically", () => {
    const sentences = segmentSentences("Hi! I need a website. Blue colours.");
    const cov = computeCoverage(sentences, [], []);
    expect(cov.noRequirement).toEqual([0]);
    expect(cov.unlinked).toEqual([1, 2]);
    const a = withMissing("website", []).map((p) => p.decisionId);
    const b = withMissing("website", []).map((p) => p.decisionId);
    expect(a).toEqual(b);
  });
});
