# Limitations and roadmap

Updated 17 Dec 2026 (Round 3).

## Changes from the plan, and why

| Plan | Now | Why |
|---|---|---|
| Claude Opus 5.5 agent + Claude Sonnet 5.5 skeptic, Anthropic tool runner | Gemini 3.5 Flash-Lite for both, in a self-hosted loop (`core/agent/llm.ts`, `run.ts`) | Zero running cost for the public demo. We measured larger Gemini models on the free tier at 6–35 s per call, too slow for the 60 s run limit. The tools, verifier, 4-check gate, catalogue and coverage are unchanged, so the honesty guarantees don't depend on the model. |
| Skeptic is a different, smaller model | Same model, separate call with its own narrow prompt and JSON output | Free-tier speed (see above). The skeptic still has no access to the agent's reasoning, and the agent cannot overrule it. |
| Golden set run in CI | Run on demand (`npx tsx eval/run.ts`) | A full live run takes about 40 minutes on the free tier's rate limits. CI runs the scripted agent tests instead. |
| shadcn/ui | Own Tailwind components | Changed in Round 2: a more distinctive design and a smaller bundle. |

## Known limitations

- **Labelled metrics depend on human labels.** Quote fidelity, unverified-Confirmed count, finish rate, rounds and speed are measured automatically. Vague-term recall, missing-decision recall and over-flagging need the team's labels (`eval/labels/`), and are reported only once those exist. We do not generate labels.
- **Free-tier limits.** Google's free tier caps requests per minute and per day. Under heavy load, runs can hit a limit and fall back to Safe Mode (verified partial results are kept, and the banner says so).
- **Free-tier data use.** Google may use free-tier inputs to improve its products (see the [privacy note](PRIVACY_SECURITY_ACCESSIBILITY.md)).
- **Masking gaps.** Names and street addresses are not detected.
- **English only.** The lexicon and sentence rules are English. Requests in other languages work poorly.
- **Run-to-run variation.** The model can phrase claims differently between runs. Statuses are stabilised by the closed catalogue, the gate and the skeptic, but they are not guaranteed identical.
- **User testing.** Formal sessions with freelancers are still to be run by the team.
- **Not yet audited:** Lighthouse scores and a manual screen-reader pass.

## Roadmap

1. **Now (Round 3):** finish team labelling of the 40-request golden set and publish evaluation report v2. Run user tests with freelancers.
2. **Next:** run the golden set nightly in CI with a small budget. Add name/address masking with an on-device model. Add more catalogue packs (events, video production).
3. **Later:** a paid-tier option for confidential work (no training on inputs). Multi-language lexicons. Shared reviews for small agencies, still without storing request text on the server.
