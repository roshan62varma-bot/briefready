# Privacy, security and accessibility

BriefReady handles client requests, which often contain names, contact details and business plans. This note says what happens to that text, what protects the app, and how it was tested. Last updated 17 Dec 2026 (Round 3).

## Privacy: where the text goes

| Step | Where | What is kept |
|---|---|---|
| Paste the request | Your browser | Saved in this browser's localStorage only. Delete any review from **Saved reviews**. |
| Privacy Shield masking | Your browser | Emails, phone numbers and links become placeholders such as `⟦EMAIL_1⟧` before anything is sent. The original text never leaves the device. |
| AI review | Our API route on Vercel, then the Google Gemini API | The server holds the masked text in memory for the length of one run (at most 60 s) and stores nothing. Logs contain run metrics only (rounds, tokens, timings), never request text. |
| Limited mode (Safe Mode) | Your browser | Rules only: nothing is sent anywhere. Works offline as an installed PWA. |

**Gemini free tier trade-off.** To keep the public demo free, the agent uses Google's Gemini API on the free tier (a Round 3 change from the Claude models in our plan). Under Google's terms, free-tier inputs may be used to improve Google's products. The app says this in its privacy note. That's why masking happens before sending, and why we advise against pasting confidential material. A paid API tier would remove this trade-off without code changes.

**What masking does not catch.** Personal names and street addresses are not detected. The composer warns users about this.

## Security

- **Least privilege for the agent.** The model can act only through six tools. None of them can browse, send messages or reach other systems. Every write goes through `record_point`, which rejects any quote that is not an exact span of the text.
- **Prompt injection.** Request text is wrapped in per-run random delimiters and treated as data. Even an obeyed injected instruction cannot add a point without a verified quote. The skeptic fails closed: if it's unavailable, Confirmed points are demoted to Unclear.
- **API hardening.** Same-origin check on POST routes, Zod validation of every body, body-size cap enforced while streaming, a per-client rate limit (12 runs per 10 min) plus a global backstop, and a 60 s run limit. Every tool call from the model is validated with Zod before it runs.
- **Headers.** Strict Content-Security-Policy (`connect-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), HSTS, `nosniff`, `X-Frame-Options: DENY`, a locked-down Permissions-Policy.
- **Secrets.** The API key lives only in Vercel's encrypted environment variables. `.env*` files are git-ignored and excluded from uploads (`.vercelignore`).

## Accessibility

- Automated: Playwright runs axe-core on the landing page and the review workspace, on desktop and on a mobile viewport, in CI on every push. Result: **0 violations** (16/16 e2e tests passing).
- Colour contrast was fixed to meet WCAG AA during Round 2 (warning banner and pencil accent).
- The landing page renders on the server, so it is readable without JavaScript.
- Status is never shown by colour alone: each point carries a text label and an icon (✓ Confirmed, ? Unclear, ! Missing).
- Not yet done: a Lighthouse audit and a screen-reader walkthrough by a person (see [Limitations and roadmap](LIMITATIONS_ROADMAP.md)).
