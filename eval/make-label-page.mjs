// Builds eval/labels/label-tool.html: a self-contained tick-box page for labelling
// the golden set. Run:  node eval/make-label-page.mjs   (after make-template.ts)
import { readFileSync, writeFileSync } from "node:fs";

const tpl = JSON.parse(readFileSync(new URL("./labels/TEMPLATE.json", import.meta.url), "utf8"));
const data = JSON.stringify(tpl).replace(/</g, "\\u003c");

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>BriefReady golden-set labelling</title>
<style>
  :root{--ink:#1d1d1f;--mut:#6b6b73;--line:#dcdce2;--bg:#f6f6f8;--acc:#2456d6;--ok:#127a3c;--warn:#a35a00;--bad:#b42318}
  *{box-sizing:border-box}
  body{margin:0;font:15px/1.5 system-ui,Segoe UI,sans-serif;color:var(--ink);background:var(--bg)}
  header{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:10px 16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;z-index:2}
  header b{font-size:16px}
  main{max-width:900px;margin:0 auto;padding:16px}
  .card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:16px;margin-bottom:14px}
  h2{font-size:15px;margin:0 0 8px}
  .req{font-size:17px;line-height:1.6;white-space:pre-wrap;user-select:text;padding:12px;border-radius:8px;background:#fbfbfd;border:1px dashed var(--line)}
  .hint{color:var(--mut);font-size:13px;margin:6px 0}
  button,select,input{font:inherit}
  button{border:1px solid var(--line);background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer}
  button.pri{background:var(--acc);color:#fff;border-color:var(--acc)}
  button:disabled{opacity:.45;cursor:not-allowed}
  .chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
  .chip{background:#fff4e0;border:1px solid #f0c98a;border-radius:999px;padding:2px 10px}
  .chip button{border:0;background:none;padding:0 0 0 6px;color:var(--bad)}
  table{width:100%;border-collapse:collapse}
  td,th{padding:6px 4px;border-bottom:1px solid #eee;text-align:left;vertical-align:middle}
  th{font-size:12px;color:var(--mut);font-weight:600}
  td.c{text-align:center;width:92px}
  tr.todo td:first-child{color:var(--bad)}
  .id{color:var(--mut);font-size:12px}
  .nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
  .grid{display:flex;flex-wrap:wrap;gap:4px}
  .grid button{padding:2px 6px;font-size:12px}
  .grid button.d{background:#e3f4e9;border-color:#9fd4b2}
  .grid button.cur{outline:2px solid var(--acc)}
  .ok{color:var(--ok)} .warn{color:var(--warn)}
</style></head>
<body>
<header>
  <b>Golden-set labelling</b>
  <label>Labeller <select id="who"><option value="">choose…</option><option>roshan</option><option>khusbu</option></select></label>
  <span id="prog"></span>
  <span style="flex:1"></span>
  <label><button id="loadBtn" type="button">Load saved file…</button><input id="loadFile" type="file" accept=".json" hidden></label>
  <button id="dl" class="pri" type="button">Download my labels file</button>
</header>
<main>
  <div class="card hint" id="intro">
    Work alone, and don't look at the app's output or the other person's labels.
    Your answers save automatically in this browser. When you finish (or to stop and continue on another computer), click
    <b>Download my labels file</b> and put it in <code>briefready/eval/labels/</code>.
  </div>
  <div class="card nav">
    <button id="prev" type="button">← Previous</button>
    <b id="rid"></b>
    <button id="next" type="button">Next →</button>
    <div class="grid" id="grid"></div>
  </div>
  <div class="card">
    <h2>1 · Client request</h2>
    <div class="req" id="text"></div>
    <p class="hint">Select a vague, conditional or relative word/phrase above with the mouse (e.g. "modern", "ASAP", "if possible"), then click:</p>
    <button id="addVague" type="button">+ Add selected words as vague</button>
    <div class="chips" id="vague"></div>
  </div>
  <div class="card">
    <h2>2 · For each decision, what does the request say?</h2>
    <p class="hint"><b>Clearly stated</b> = settled clearly and specifically. <b>Vague only</b> = mentioned, but not clearly. <b>Not mentioned</b> = nothing about it at all.</p>
    <table><thead><tr><th>Decision</th><th class="c">Clearly stated</th><th class="c">Vague only</th><th class="c">Not mentioned</th></tr></thead>
    <tbody id="dec"></tbody></table>
  </div>
  <div class="card nav">
    <span id="status"></span><span style="flex:1"></span>
    <button id="done" class="pri" type="button">Mark done &amp; next →</button>
  </div>
</main>
<script>
const TPL = ${data};
const IDS = Object.keys(TPL);
let who = "", st = {}, i = 0;
const $ = (s) => document.getElementById(s);
const blank = () => Object.fromEntries(IDS.map((k) => [k, { vague: [], ans: {}, done: false }]));
const key = () => "briefready-labels-" + who;
function save() { if (who) localStorage.setItem(key(), JSON.stringify(st)); }
function load() { st = blank(); try { const s = JSON.parse(localStorage.getItem(key()) || "null"); if (s) for (const k of IDS) if (s[k]) st[k] = s[k]; } catch {} }
const decs = (k) => TPL[k].decision_ids.map((d) => { const j = d.indexOf(" = "); return { id: d.slice(0, j), label: d.slice(j + 3) }; });
const complete = (k) => decs(k).every((d) => st[k].ans[d.id]);
function render() {
  const off = !who;
  document.querySelectorAll("main button, #dl").forEach((b) => (b.disabled = off));
  if (off) { $("text").textContent = "Choose your name at the top to start."; $("dec").innerHTML = ""; $("vague").innerHTML = ""; $("grid").innerHTML = ""; $("prog").textContent = ""; return; }
  const k = IDS[i], s = st[k];
  $("rid").textContent = k + "  (" + (i + 1) + " of " + IDS.length + ")";
  $("text").textContent = TPL[k].text;
  $("vague").innerHTML = "";
  const bad = s.vague.filter((v) => cutOff(TPL[k].text, v)).length;
  s.vague.forEach((v, n) => { const c = document.createElement("span"); c.className = "chip"; c.textContent = v;
    if (cutOff(TPL[k].text, v)) { c.style.background = "#fde8e8"; c.style.borderColor = "#e9a0a0"; c.title = "Cut off: remove it and select the whole word again"; } const x = document.createElement("button"); x.type = "button"; x.textContent = "×"; x.title = "Remove"; x.onclick = () => { s.vague.splice(n, 1); s.done = false; save(); render(); }; c.append(x); $("vague").append(c); });
  if (!s.vague.length) $("vague").innerHTML = '<span class="hint">No vague words added (fine if there are none).</span>';
  $("dec").innerHTML = "";
  for (const d of decs(k)) {
    const tr = document.createElement("tr"); if (!s.ans[d.id]) tr.className = "todo";
    tr.innerHTML = "<td>" + d.label + ' <span class="id">' + d.id + "</span></td>";
    for (const v of ["confirmed", "unclear", "missing"]) {
      const td = document.createElement("td"); td.className = "c";
      const r = document.createElement("input"); r.type = "radio"; r.name = "d-" + d.id; r.checked = s.ans[d.id] === v;
      r.setAttribute("aria-label", d.label + ": " + v);
      r.onchange = () => { s.ans[d.id] = v; s.done = false; save(); render(); };
      td.append(r); tr.append(td);
    }
    $("dec").append(tr);
  }
  const left = decs(k).filter((d) => !s.ans[d.id]).length;
  $("status").innerHTML = bad ? '<span class="warn">' + bad + " vague word(s) are cut off (red): click × and select the whole word again</span>" : s.done ? '<span class="ok">✓ Done</span>' : left ? '<span class="warn">' + left + " decision(s) still to answer</span>" : "Ready to mark done";
  $("done").disabled = left > 0 || bad > 0;
  $("prev").disabled = i === 0; $("next").disabled = i === IDS.length - 1;
  const n = IDS.filter((x) => st[x].done).length;
  $("prog").innerHTML = (n === IDS.length ? '<span class="ok">' : "") + n + " / " + IDS.length + " done" + (n === IDS.length ? " — download your file!</span>" : "");
  $("grid").innerHTML = "";
  IDS.forEach((x, n2) => { const b = document.createElement("button"); b.type = "button"; b.textContent = x; if (st[x].done) b.className = "d"; if (st[x].vague.some((v) => cutOff(TPL[x].text, v))) { b.className = ""; b.style.background = "#fde8e8"; } if (n2 === i) b.classList.add("cur"); b.onclick = () => { i = n2; render(); scrollTo(0, 0); }; $("grid").append(b); });
}
$("who").onchange = (e) => { who = e.target.value; load(); i = Math.max(0, IDS.findIndex((k) => !st[k].done)); render(); };
$("prev").onclick = () => { i--; render(); scrollTo(0, 0); };
$("next").onclick = () => { i++; render(); scrollTo(0, 0); };
const W = /[\\p{L}\\p{N}'’-]/u;
// Grow a selection to whole words, then trim spaces and punctuation at both ends.
function snap(text, a, b) {
  while (a > 0 && W.test(text[a - 1]) && W.test(text[a])) a--;
  while (b < text.length && W.test(text[b]) && W.test(text[b - 1])) b++;
  while (a < b && !W.test(text[a])) a++;
  while (b > a && !W.test(text[b - 1])) b--;
  return text.slice(a, b);
}
// Drop spaces and punctuation at the ends of a saved word (keeps the words themselves).
function tidy(v) { let a = 0, b = v.length; while (a < b && !W.test(v[a])) a++; while (b > a && !W.test(v[b - 1])) b--; return v.slice(a, b); }
// A saved vague word is "cut off" if it starts or ends in the middle of a word.
function cutOff(text, v) {
  const a = text.indexOf(v); if (a < 0) return true; const b = a + v.length;
  return (a > 0 && W.test(text[a - 1]) && W.test(text[a])) || (b < text.length && W.test(text[b]) && W.test(text[b - 1]));
}
$("addVague").onclick = () => {
  const k = IDS[i], selObj = getSelection(), box = $("text");
  if (!selObj.rangeCount || !String(selObj).trim()) return alertMsg("Select a word or phrase in the request first.");
  const r = selObj.getRangeAt(0);
  if (!box.contains(r.startContainer) || !box.contains(r.endContainer)) return alertMsg("Select words inside the request text only.");
  const pre = document.createRange(); pre.selectNodeContents(box); pre.setEnd(r.startContainer, r.startOffset);
  const a = pre.toString().length, sel = snap(TPL[k].text, a, a + r.toString().length);
  if (!sel) return alertMsg("Select a word or phrase in the request first.");
  if (!st[k].vague.includes(sel)) st[k].vague.push(sel);
  st[k].done = false; getSelection().removeAllRanges(); save(); render();
};
function alertMsg(m) { $("status").innerHTML = '<span class="warn">' + m + "</span>"; }
$("done").onclick = () => { const k = IDS[i]; if (!complete(k)) return; st[k].done = true; save(); const nx = IDS.findIndex((x, n) => n > i && !st[x].done); const any = IDS.findIndex((x) => !st[x].done); i = nx >= 0 ? nx : any >= 0 ? any : i; render(); scrollTo(0, 0); };
function out() {
  const o = {};
  for (const k of IDS) { const s = st[k], a = s.ans;
    o[k] = { text: TPL[k].text, decision_ids: TPL[k].decision_ids, vague: s.vague.slice(),
      missing: Object.keys(a).filter((d) => a[d] === "missing"), confirmed: Object.keys(a).filter((d) => a[d] === "confirmed"), done: !!s.done }; }
  return o;
}
$("dl").onclick = () => {
  const b = new Blob([JSON.stringify(out(), null, 2) + "\\n"], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = who + ".json"; a.click(); URL.revokeObjectURL(a.href);
};
$("loadBtn").onclick = () => { if (!who) return; $("loadFile").click(); };
$("loadFile").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try { const j = JSON.parse(await f.text()); st = blank();
    for (const k of IDS) if (j[k]) { const ans = {}; (j[k].confirmed || []).forEach((d) => (ans[d] = "confirmed")); (j[k].missing || []).forEach((d) => (ans[d] = "missing"));
      if (j[k].done) decs(k).forEach((d) => { if (!ans[d.id]) ans[d.id] = "unclear"; });
      const vg = [...new Set((j[k].vague || []).map(tidy).filter(Boolean))]; st[k] = { vague: vg, ans, done: !!j[k].done && !vg.some((v) => cutOff(TPL[k].text, v)) }; }
    const fix = IDS.findIndex((k) => !st[k].done); if (fix >= 0) i = fix;
    save(); render(); } catch { alertMsg("That file could not be read."); }
  e.target.value = "";
};
render();
</script>
</body></html>
`;
writeFileSync(new URL("./labels/label-tool.html", import.meta.url), html);
console.log("Wrote eval/labels/label-tool.html (" + Object.keys(tpl).length + " requests)");
