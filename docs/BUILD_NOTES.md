# Build notes (working design, Round 2)

Source of truth for the product: the Round 1 plan (`C:\Users\Dell\OneDrive\Documents\tryhackingme\_handoff\BriefReady_Handoff\round1\template.html`, text dump in the handoff). Keep every claim consistent with it: 6 tools, 4-check gate, 10 rounds, 60 s, ≤7 questions, 10-section brief, Opus 5.5 agent + Sonnet 5.5 skeptic, I1/I2/I3.

## Decisions taken with the user (10 Dec 2026)
- Build ALL of it (agent included) on Roshan's machine; disclose AI assistance in DISCLOSURES.md; contribution statements must match reality.
- User adds `ANTHROPIC_API_KEY` to `.env.local` themselves. Never read/print it.
- Project lives at `C:\Users\Dell\briefready` (outside OneDrive).
- ASK before: creating the GitHub repo / pushing, deploying to Vercel, anything outward-facing.

## Architecture
- `core/` pure TS shared by server, browser, tests: `schemas.ts` (Zod contract + SSE events), `text/segment.ts`, `privacy/mask.ts` (⟦EMAIL_1⟧ tokens + offset map), `catalogue/catalogue.ts` (decisions, packs, brief sections, type detection), `rules/lexicon.ts` + `rules/scan.ts` (vague terms, chrono dates, money), `verifier/quote.ts` (exact → normalized → tiny-fuzzy span snap), `verifier/gate.ts` (4-check gate), `coverage.ts`, `questions.ts` (validate ≤35 words / no new facts, rank, top 7), `brief.ts` (10-section brief, checklist, Markdown / chat / questions export), `safe-mode.ts` (rules-only review).
- All spans are offsets into the MASKED text (what the agent sees). Browser segments the masked text with the same function and maps spans to the original with `maskedRangeToOriginal` for display.
- Agent: `core/agent/` — Anthropic TS SDK `client.beta.messages.toolRunner` with `betaZodTool` (strict), `thread: false` (privacy: no server-side thread), `max_iterations: 10`, AbortController (60 s + client abort), token budget, `fallbacks: "default"` + beta `server-side-fallback-2026-07-01`, top-level `cache_control` ephemeral, effort from env (default medium), thinking adaptive (Opus 5.5 can't disable). Forced tool_choice is a 400 on Opus 5.5 → auto + prompt.
- Skeptic: Sonnet 5.5 via `client.beta.messages.parse` + `betaZodOutputFormat`; inferred → demote to Unclear IMPLIED; agent can't re-confirm.
- Tools: load_catalogue, record_point (verify + gate; accepted/demoted/rejected; `replace_id` for self-correction), challenge_points, check_coverage (marks no-requirement sentences; Missing computed by code), draft_question, finish_review (exit checks). Medium-criticality open items get template questions from code.
- After the run (finished or limit hit): coverage computed by code; if not finished, Safe-Mode rules fill uncovered vague terms + template questions (`filledByRules`).
- API: `POST /api/agent` (SSE), `POST /api/agent/reply` (I2, proposals = points with source "reply"), `GET /api/health`. Guards: Zod, size caps, same-origin check, in-memory rate limit, no content logging (metrics only). Client hints are recomputed server-side, never trusted.
- Client: Zustand + persist(localStorage) drafts, input-hash cache, Delete all. Safe Mode in the browser when health says agent unavailable / offline / stream fails. PWA via `public/sw.js` + `app/manifest.ts`.
- Tests: Vitest for core + agent (scripted fake `fetch` into the real SDK runner), Playwright e2e in Safe Mode, eval/ golden set (rules eval in CI; agent eval when key present).

## Status (10 Dec 2026, before context compaction)
- Commits: M1 core (24 tests pass) · M2 agent · M3 API + guards · UI v1. Prod server tested on :3000 (home 200, health "unconfigured", agent 503 without key, cross-site POST 403).
- User has not added ANTHROPIC_API_KEY yet (they copy .env.example to .env.local themselves; a hook blocks Claude from touching .env.local).
- NEXT (user request): professional UI/UX redesign — real landing/front page with hero, header/nav, how-it-works, live interactive demo, polished typography (display + text font), motion/animations, micro-interactions, distinctive non-"vibe-coded" visual identity. Keep all functionality and a11y (icon+word+colour, keyboard, labels). Load the frontend-design skill first. Then: Playwright + axe e2e, CI, README, DISCLOSURES.md, eval set; ASK before GitHub repo / Vercel deploy.

## Status (10 Dec 2026, afternoon)
- UI redesign done (0b7b1a2): proof-sheet landing, live-highlight composer, agent progress strip, restyled workspace. Fonts Bricolage Grotesque (UI) + Newsreader (client's words).
- Tests: 24 unit (Vitest) + 16 e2e (Playwright, desktop + mobile, axe zero violations, forced Limited mode). CI workflow in .github/workflows/ci.yml. README + DISCLOSURES.md written (55fd9f1).
- Run e2e against a separate port so the user's server is untouched: `E2E_PORT=3100 npx playwright test`.
- Open: live agent never run (no key yet); 40-request golden set needs team labelling (do not fabricate labels); GitHub repo + Vercel deploy need the user's OK; Round 2 write-ups and contribution statements.

## Round 3 (17 Dec 2026)
- Agent switched from Claude to Gemini free tier (zero cost): `core/agent/llm.ts` is a fetch-based Gemini client; `run.ts` is a self-hosted loop (10 rounds, 60 s, token budget), Zod validates every tool call; skeptic uses JSON output on Flash-Lite. Tests script the model (`tests/agent.test.ts`).
- CI: `typecheck` runs `next typegen` first (LayoutProps types).
- Model choice measured live on 17 Dec: 3.8 Flash (the -latest alias) 6–20 s per call, 3.5 Flash ~35 s, 3.5 Flash-Lite 0.5–5 s. Live bakery run on Flash-Lite: finished, 8 rounds, 22 s, 11 quotes verified, skeptic demoted the launch-event date.
