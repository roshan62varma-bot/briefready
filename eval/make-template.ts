/** Writes eval/labels/TEMPLATE.json: one empty entry per request, with the decision ids allowed for its type. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { decisionsFor } from "@/core/catalogue/catalogue";
import type { ProjectType } from "@/core/schemas";

const reqs = JSON.parse(readFileSync("eval/requests.json", "utf8")) as { id: string; type: ProjectType; text: string }[];
const out: Record<string, unknown> = {};
for (const r of reqs) {
  out[r.id] = { text: r.text, decision_ids: decisionsFor(r.type).map((d) => `${d.id} = ${d.label}`), vague: [], missing: [], confirmed: [], done: false };
}
mkdirSync("eval/labels", { recursive: true });
writeFileSync("eval/labels/TEMPLATE.json", JSON.stringify(out, null, 2));
console.log(`Wrote eval/labels/TEMPLATE.json (${reqs.length} requests)`);
