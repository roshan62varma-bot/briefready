# Evaluation results (17 and 19 Dec 2026)

Live agent on the deployed site, Gemini 3.5 Flash-Lite (free tier), 40-request golden set. Raw outputs and reports are in `results/`.

## Final agent: all 40 requests (`agent-merged`)

The 17 valid runs from Run 2 (17 Dec) plus the 23 re-run on 19 Dec (`agent-2026-12-19T13-15-13`), same agent version.

| Metric | Result | Target |
|---|---|---|
| Quote fidelity | **100%** (218/218) | 100% (met) |
| Confirmed items without a verified span | **0** of 145 | 0 (met) |
| Agent finish rate | **100%** (40/40) | ≥95% (met) |
| Tool rounds per run, median (max) | 4 (7) | median ≤7, cap 10 (met) |
| Full run time, median / p90 | 6.2 s / 13.1 s | <45 s (met) |
| Missing-decision recall | 98.0% (Roshan), 96.4% (Khusbu) | ≥85% (met) |
| Vague-term recall | 61.5% (Roshan), 58.4% (Khusbu) | ≥90% (**missed**) |
| Over-flagging | 14.1% (Roshan), 11.5% (Khusbu) | ≤10% (**missed**) |

**Change after this run:** After that run, a live check showed the skeptic had let an event date ("launch event is on 15 January") through as a Confirmed deadline. We now block this in code and added tests. The scores above were measured before this change; it was re-checked on the live site, but the 40 requests were not re-run.

## Run 1: all 40 requests (`agent-2026-12-17T00-54-37`)

| Metric | Result | Target |
|---|---|---|
| Quote fidelity (quotes that are exact spans of the request) | **100%** (202/202) | 100% |
| Confirmed items without a verified span | **0** of 127 | 0 |
| Agent finish rate | 90% (36/40) | ≥95% |
| Tool rounds per run, median (max) | 7 (10) | median ≤7, cap 10 |
| Full run time, median / p90 | 11.0 s / 16.8 s | <45 s |

**Finding:** the 4 unfinished runs hit the 10-round cap. A trace showed the agent drafting only some of the required questions, being sent back by `finish_review`, and losing 2 rounds. **Fix** (commit `5bee792`): the prompt now asks for every open question and `finish_review` in one turn. Unfinished runs still return verified results; Safe Mode fills the gaps.

## Run 2: after the fix (`agent-2026-12-17T04-02-17`)

17 of 40 requests completed. The other 23 failed on the evaluating PC (network dropout, `TypeError` before reaching the server) and say nothing about the agent.

| Metric (17 runs) | Run 1 (same requests) | Run 2 |
|---|---|---|
| Agent finish rate | see Run 1 | **100%** (17/17) |
| Tool rounds per run, median (max) | — | **4 (7)** |
| Full run time, median / p90 | — | 9.3 s / 15.9 s |
| Quote fidelity | 100% | 100% (95/95) |

## Retry of the 23 (`agent-2026-12-17T04-37-41`)

This run hit **Google's free-tier daily quota** (`429 RESOURCE_EXHAUSTED`) after about 100 evaluation runs in one day. Affected runs fell back to Safe Mode as designed. Quote fidelity stayed at 100% and no unverified Confirmed items appeared, but these runs don't measure the agent. They're kept as evidence of graceful degradation. The 23 were re-run on 19 Dec (below).

## Labelled metrics (Run 1, all 40 requests)

| Labeller | Vague-term recall (target ≥90%) | Missing-decision recall (≥85%) | Over-flagging (≤10%) |
|---|---|---|---|
| Roshan | 52.3% (missed) | 98.5% (met) | 15.9% (missed) |
| Khusbu | 51.3% (missed) | 96.7% (met) | 12.5% (missed) |

The labellers agree on 543 of 688 decision labels (79%).

A vague term counts as found only if an Unclear item quotes the whole labelled phrase. Many misses are inside quotes the agent marked Confirmed (e.g. "cozy and warm"); in others the agent quoted only part of the phrase.

Label history: Roshan's first file had vague phrases cut off mid-word by the labelling page. The page was fixed and Roshan re-selected them; the decision answers did not change. The `done` flag was then set on 24 re-edited requests that had not been re-marked.
