# Evaluation report (agent, merged from 2 files)

Requests: 40 · errors: 0

## Without labels

| Metric | Result | Target |
|---|---|---|
| Quote fidelity (quotes that are exact spans) | 100.0% (218/218) | 100% |
| Confirmed items without a verified span | 0 of 145 | 0 |
| Agent finish rate | 100.0% | ≥95% |
| Tool rounds per run (median / max) | 4 / 7 | median ≤7, cap 10 |
| Full run time (median / p90) | 6.2 s / 13.1 s | <45 s |

## With labels

| Labeller | Labelled | Vague-term recall (≥90%) | Missing-decision recall (≥85%) | Over-flagging (≤10%) |
|---|---|---|---|---|
| khusbu | 40 | 58.4% | 96.4% | 11.5% |
| roshan | 40 | 61.5% | 98.0% | 14.1% |