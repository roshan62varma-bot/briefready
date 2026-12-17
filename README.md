# BriefReady

Turn a vague client request into a project brief you can defend.

Paste one project request from chat or email. An AI agent separates what the client **confirmed** (each point backed by their exact words) from wording that is **unclear** and decisions that are **missing**. It then builds an editable brief, a deliverables checklist and up to seven ranked questions to send back. Nothing is presented as fact unless the client said it: open fields read “To be confirmed”.

Built by team **AIBeast** for the TryHackingMe Hackathon (theme: Agentic AI).

- **Live app:** _added after deployment_
- **No sign-in needed.** Reviews are stored in your browser only.

## What it does

| | |
|---|---|
| Paste and review | Sample requests, project-type detection (Website, Mobile app, Branding/Design, Content/Marketing, Other), live highlighting of vague words as you type |
| Side-by-side review | The original request with highlights; click a highlight to open its point, or a point to find its words |
| Three-state board | ✓ Confirmed, ? Unclear (with a reason such as vague, conditional or relative time), ! Missing; readiness score and coverage meter |
| Brief and checklist | A ten-section brief built from confirmed details only; every field is editable and labelled Request / Client reply / Added by you |
| Questions | Up to seven, ranked by impact on scope, cost and timeline; edit and copy as a ready-to-send message |
| Export | Copy as Markdown, copy questions, download `brief.md`, print |
| Live agent trace | Each tool call and verdict streams in as it happens; Stop at any time and keep the verified results |
| Client reply merge | Paste the client’s answer; the agent proposes changes quoting the reply, and you accept or reject each one |
| Limited mode | If the AI is unavailable or you are offline, a rule engine reviews the request in the browser and a banner says so |

## How the agent stays honest

The guarantees are enforced by code the agent must go through, not by the prompt.

1. **Nothing invented.** `record_point` is the only way to add a point. It rejects any quote that is not an exact span of the request, and a four-check gate (marked confirmed, quote found, no vague or conditional wording, every number and date in the claim appears in the quote) demotes anything that fails to Unclear.
2. **Nothing dropped.** `check_coverage` links every sentence to a point or marks it “no requirement”. Missing decisions are computed by code from a closed decision catalogue, never by the model.
3. **A second opinion.** A separate skeptic call (Gemini 3.5 Flash-Lite, own narrow prompt) asks of each confirmed point: “stated or inferred?” Inferred points are demoted, and the agent cannot overrule it. If the skeptic is unavailable, points are demoted (fail closed).
4. **You decide.** The browser re-verifies every quote it receives, and everything stays editable.

Limits per run: 10 tool rounds, 60 seconds and a token budget. When a limit is hit, verified results are kept and the rule engine fills the rest.

## Architecture

```
Browser                                         Server (Next.js route handlers, stateless)
───────                                         ──────────────────────────────────────────
mask emails/phones/links  ─┐
split sentences            │  POST /api/agent  ─▶ guards: same-origin, Zod, size cap, rate limit
rule scan (instant hints)  │  (masked text)       │
                           │                      ▼
                           │                   Gemini 3.5 Flash-Lite agent loop (Zod-validated tools)
                           │                     load_catalogue · record_point · challenge_points
                           │                     check_coverage · draft_question · finish_review
                           │                      │            └─ skeptic: Gemini 3.5 Flash-Lite
re-verify quotes  ◀────────┘  ◀── SSE stream ─────┘
render board / brief / questions
store drafts in localStorage
```

- `GET /api/health` reports whether the agent is reachable; it drives the Limited mode banner.
- `POST /api/agent/reply` merges a client reply (Reply Merge).
- No database, no accounts, no request text in server logs (metrics only).

## Tech stack

TypeScript, Next.js 16 (App Router), React 19, Tailwind CSS 4, Zustand, Zod, Google Gemini API (REST, free tier), chrono-node, fastest-levenshtein, `Intl.Segmenter`, lucide-react, Vitest, Playwright with axe-core, GitHub Actions.

## Run it locally

Requires Node.js 22 or later.

```bash
npm install
cp .env.example .env.local   # then paste your Gemini API key (Google AI Studio) into .env.local
npm run build && npm start   # http://localhost:3000
```

Without a key the app runs in Limited mode (rule engine only).

| Variable | Purpose | Default |
|---|---|---|
| `GEMINI_API_KEY` | Enables the AI agent | none (Limited mode) |
| `GEMINI_MODEL` / `GEMINI_SKEPTIC_MODEL` | Override the agent / skeptic model | `gemini-3.5-flash-lite` for both |
| `AGENT_EFFORT` | `low`, `medium` or `high` | `medium` |
| `RATE_LIMIT_RUNS` | Runs per client per 10 minutes | `12` |
| `RATE_LIMIT_GLOBAL_RUNS` | Runs per server instance per 10 minutes | `300` |

## Tests

```bash
npm run check      # type-check, lint, unit tests
npm run test:e2e   # Playwright: end-to-end flows and axe accessibility checks, desktop and mobile
```

The end-to-end suite forces Limited mode, so it never calls the model.

## Security and privacy

- Contact details are masked in the browser before anything is sent; the model only sees placeholders such as `⟦EMAIL_1⟧`.
- Request text is wrapped in per-run random delimiters and treated as data; injected instructions cannot add points because every point needs a verified quote.
- API routes reject cross-site requests, validate input with Zod, cap body size while streaming, and rate-limit per client with a global backstop.
- Strict Content-Security-Policy, `frame-ancestors 'none'`, HSTS, `nosniff` and a locked-down Permissions-Policy.
- Nothing is stored on the server. Drafts live in your browser and can be deleted from Saved reviews.

More detail: [privacy, security and accessibility](docs/PRIVACY_SECURITY_ACCESSIBILITY.md) · [limitations and roadmap](docs/LIMITATIONS_ROADMAP.md).

## Evaluation

A 40-request golden set lives in `eval/`. Run `npx tsx eval/run.ts` (Safe Mode, offline) or `npx tsx eval/run.ts --endpoint <live URL>` (live agent). Labelled metrics come only from team-written labels; see [eval/README.md](eval/README.md).

## Project layout

```
app/            pages, API routes, manifest
components/     landing page, workspace, panels
hooks/          SSE client for the agent
core/           schemas, agent, tools, verifier, gate, catalogue, lexicon, rules, privacy, brief
lib/            browser store, samples, server guards
tests/          unit tests (Vitest)
e2e/            end-to-end and accessibility tests (Playwright)
docs/           build notes and decisions
```

## Disclosures

See [DISCLOSURES.md](DISCLOSURES.md) for AI assistance, templates and third-party code.
