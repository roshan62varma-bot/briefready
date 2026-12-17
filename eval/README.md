# Golden-set evaluation

40 realistic client requests (`requests.json`): 8 each for website, mobile app, branding, content and other.

## Run it

```bash
npx tsx eval/run.ts                                         # Safe Mode (rules only), offline
npx tsx eval/run.ts --endpoint https://briefready-six-rust.vercel.app   # live agent, ~40 min (throttled to the API rate limit)
npx tsx eval/run.ts --score eval/results/<file>.json        # re-score a saved run, e.g. after adding labels
```

Each run saves the raw output (`results/<mode>-<time>.json`) and a report (`.md`).

## What is measured

| Metric | Needs labels? | Target |
|---|---|---|
| Quote fidelity: every quote is an exact span of the request | no | 100% |
| Confirmed items without a verified span | no | 0 |
| Agent finish rate, tool rounds, run time | no | ≥95%, median ≤7, <45 s |
| Vague-term recall | yes | ≥90% |
| Missing-decision recall | yes | ≥85% |
| Over-flagging | yes | ≤10% |

Labelled metrics are reported **only** from labels written by team members. Nothing is filled in automatically.

## Labelling guide (about 1 hour for 40 requests)

1. Copy `labels/TEMPLATE.json` to `labels/<your-name>.json` (e.g. `labels/roshan.json`). Each labeller works alone, without looking at the app's output or the other person's file.
2. For each request, read `text` and fill in:
   - `vague`: words or short phrases that need clarifying because they are vague, conditional or relative. Copy them exactly as written, e.g. `["modern", "simple", "ASAP", "if possible"]`.
   - `missing`: decision ids (from `decision_ids`, the part before `=`) that the request does **not** settle at all, e.g. `["hosting", "budget"]`.
   - `confirmed`: decision ids the request settles **clearly and specifically**, e.g. `["features"]` for "It needs a menu page and a contact form".
   - Leave a decision out of all three lists if it's mentioned only vaguely (that is "unclear").
   - Set `"done": true` when you finish that request. Only `done` requests are scored.
3. Run `npx tsx eval/run.ts --score eval/results/<latest agent file>.json`. Results are reported per labeller, so the difference between the two labellers is visible too.
