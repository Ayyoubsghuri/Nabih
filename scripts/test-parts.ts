/** npx tsx scripts/test-parts.ts: everything that is asked for in one request is done: the list the model gets, the check of each part, the way back to work. */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih parts "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1800)}`); if (!ok) bad++; };
let next: Array<Record<string, any>> = [], reviews: object[] = [], got: any[] = [], checked: string[] = [];
const ollama = http.createServer(async (q, r) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (q.url !== "/api/chat") return void r.end("{}");
  const j = JSON.parse(b), review = /You are the REVIEWER/.test(j.messages[0].content);
  if (review) checked.push(j.messages[1].content);
  else if (!j.format) got.push(j);
  const say = review ? { content: JSON.stringify(reviews.shift() ?? { asked: [], verdict: "pass", checks: [], fixes: [] }) } : j.format ? { content: "{}" } : next.shift() ?? { content: "Done." };
  r.end(JSON.stringify({ message: say }) + "\n" + JSON.stringify({ message: {}, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => ollama.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(ollama.address() as any).port}`;
const { partsOf, hasRules, wantsShort } = await import("../server/parts.ts");
const { parseReview, inspectFiles } = await import("../server/reviewer.ts");
const { startServer } = await import("../server/app.ts");
const port = await startServer({ port: 0, production: true });

for (const [t, n] of [["sort the table by age, color the total row yellow and make a chart", 3], ["1. add borders\n2. remove empty rows\n3. save as pdf", 3], ["رتب الجدول حسب العمر ولون السطر الأخير ثم احفظه pdf", 3], ["Trie le tableau, ajoute une colonne total et mets le titre en gras", 3],
  ["make a report about tea and coffee in Arabic", 0], ["write \"add this and remove that\" in the title", 0], ["hello", 0], ["what is the capital of France?", 0], [`summarise this:\n${"A long text, and it says to do things. ".repeat(60)}`, 0]] as const) is(`${n || "one"} thing(s): ${t.slice(0, 60)}`, partsOf(t).length === n, partsOf(t));
is("rules are seen", hasRules("a letter in 5 lines without dates") && hasRules("en 3 phrases") && hasRules("في 5 أسطر بدون تواريخ") && !hasRules("write a letter to my boss"));
is("short is what the user wants", wantsShort("a short letter") && wantsShort("in 2 sentences") && !wantsShort("a report about water"));
const r = parseReview('{"asked":[{"part":"a chart","note":"no chart","done":false}],"verdict":"pass","checks":[],"fixes":[]}');
is("a part that is not done is never a pass", r?.verdict === "fix" && /not done: a chart/.test(r.fixes[0]), r);

const chat = async (content: string) => {
  got = []; checked = [];
  return fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { model: "fake:1b", planFirst: false }, session: `p${Math.random()}`, messages: [{ role: "user", content }] }) }).then((x) => x.text());
};
const call = (name: string, args: object) => ({ content: "", tool_calls: [{ function: { name, arguments: args } }] });
const shown = (s: string) => s.split("\n").filter((l) => l.startsWith("data: {")).map((l) => JSON.parse(l.slice(6))).filter((e) => e.type === "text_delta").map((e) => e.text).join("");
try {
  next = [call("create_spreadsheet", { name: "villages.xlsx", columns: ["Village", "Families"], rows: [["Ait Test", 41], ["Oued Essai", 17]] }), { content: "Done, the first one." }, call("make_chart", { labels: ["Ait Test", "Oued Essai"], values: [41, 17], title: "Families" }), { content: "Both are made." }];
  reviews = [{ asked: [{ part: "excel file", note: "villages.xlsx", done: true }, { part: "make a chart", note: "no chart was made", done: false }], verdict: "pass", checks: [], fixes: [] }];
  const out = await chat("make an excel file with the villages Ait Test 41 and Oued Essai 17, and make a chart of the families");
  is("the model gets the list", /2 things are asked for/.test(got[0].messages.at(-1).content) && /2\. make a chart/.test(got[0].messages.at(-1).content), got[0].messages.at(-1));
  is("the reviewer gets each part and the real file", /ITS PARTS/.test(checked[0] ?? "") && /Oued Essai/.test(checked[0] ?? ""), checked);
  is("what is missing sends it back to work", got.some((g) => /not done: make a chart \(no chart was made\)/.test(g.messages.at(-1).content)), got.map((g) => g.messages.at(-1)));
  is("the user sees only the finished answer", shown(out).includes("Both are made.") && !shown(out).includes("the first one"), shown(out));
  is("the second work is checked again", checked.length === 2, checked.length);
  next = [{ content: "Paris." }];
  await chat("what is the capital of France?");
  is("a plain question is not made slower", got.length === 1 && !checked.length && !/things are asked/.test(got[0].messages.at(-1).content), { got: got.length, checked });
  const { workPath } = await import("../server/config.ts");
  const X = (await import("xlsx")).default ?? (await import("xlsx"));
  const wb = X.utils.book_new();
  for (const s of ["January", "February"]) X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Item", "Price"], [`${s} tea`, 12]]), s);
  const p = workPath("resultats/months.xlsx");
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, X.write(wb, { type: "buffer", bookType: "xlsx" }));
  const seen = (await inspectFiles([p])).text;
  is("every sheet is seen by the reviewer", /February tea/.test(seen) && /2 sheets/.test(seen), seen);
} catch (e: any) {
  is("no error", false, e?.stack ?? String(e));
}
console.log(bad ? `${bad} BAD` : "all right");
fs.rmSync(box, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
