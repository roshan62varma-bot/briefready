# Disclosures

The hackathon rules ask teams to disclose templates, boilerplate, reused code and significant AI assistance. This file covers all of them.

## AI assistance

- **Significant AI assistance was used to write this code.** Most of the application code, tests and documentation were generated with Claude Code (Anthropic), running Claude Opus 5.5, under the direction of the team. The team set the plan, the requirements and the design decisions, reviewed the output, and ran the tests.
- Commits written with AI assistance carry a `Co-Authored-By: Claude` trailer, so the commit history shows it.
- The 40 golden-set requests in `eval/requests.json` were written with Claude's help. The evaluation labels (`eval/labels/<name>.json`) are written by team members only; no labels are generated.
- The Round 1 plan was also drafted with Claude’s help and reviewed by the team (stated in its Appendix C).
- The product itself calls the Google Gemini API at run time (free tier): Gemini 3.5 Flash-Lite runs both the review agent and the skeptic (separate calls with separate prompts). Larger Gemini models were tested on the free tier but took 6–35 s per call, too slow for the 60 s run limit. **Plan change in Round 3:** the Round 1 and 2 plan named Claude Opus 5.5 and Sonnet 5.5; the team switched to Gemini's free tier so the public demo costs nothing. The tools, verifier, gate, catalogue and coverage are unchanged. Trade-off: Google may use free-tier inputs to improve its products, which the in-app privacy note states.

## Templates and boilerplate

- The project was scaffolded with `create-next-app` (Next.js). Starter files were replaced; `AGENTS.md` and some config files come from the scaffold.

## Third-party code

All dependencies are open-source packages installed from npm and listed in `package.json`. No code was copied from other projects. Notable ones:

| Package | Use | Licence |
|---|---|---|
| next, react, react-dom | Framework | MIT |
| zod | Schemas shared by server, tools and UI | MIT |
| zustand | Browser state and localStorage persistence | MIT |
| chrono-node | Date detection in the rule engine | MIT |
| fastest-levenshtein | Snapping near-miss quotes to the exact span | MIT |
| tailwindcss | Styling | MIT |
| lucide-react | Icons | ISC |
| vitest, @playwright/test, @axe-core/playwright | Testing | MIT / Apache-2.0 / MPL-2.0 |

Fonts: Bricolage Grotesque and Newsreader from Google Fonts (SIL Open Font License), self-hosted by `next/font`.

## Content

The sample requests in `lib/samples.ts` are fictional and were written for this project. Any resemblance to real businesses is accidental. The phone number and email in the samples are made up.

## Statistics in the plan

Research figures quoted in the Round 1 plan (iHire 2026, PMI 2014 and 2018, Upwork 2023) come from the public sources cited there.
