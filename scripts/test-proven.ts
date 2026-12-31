/** npx tsx scripts/test-proven.ts: each tool opens its own file again, tells the model what is wrong, and no second reading is asked of the model. */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih proven "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1500)}`); if (!ok) bad++; };
let next: Array<Record<string, any>> = [], got: any[] = [], reviews = 0;
const ollama = http.createServer(async (q, r) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (q.url !== "/api/chat") return void r.end("{}");
  const j = JSON.parse(b), review = /You are the REVIEWER/.test(j.messages[0].content);
  if (review) reviews++; else if (!j.format) got.push(j);
  const say = review ? { content: '{"asked":[],"verdict":"pass","checks":[],"fixes":[]}' } : j.format ? { content: "{}" } : next.shift() ?? { content: "Done." };
  r.end(JSON.stringify({ message: say }) + "\n" + JSON.stringify({ message: {}, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => ollama.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(ollama.address() as any).port}`;
const { executeTool } = await import("../server/tools.ts");
const { prove } = await import("../server/proven.ts");
const { workPath } = await import("../server/config.ts");
const { startServer } = await import("../server/app.ts");
const port = await startServer({ port: 0, production: true });
const does = (name: string, args: object) => executeTool(name, args as any);
const call = (name: string, args: object) => ({ content: "", tool_calls: [{ function: { name, arguments: args } }] });
try {
  const made = await does("create_spreadsheet", { name: "tea.xlsx", columns: ["Item", "Price"], rows: [["Green tea", 12], ["Mint", 5]] });
  is("a new table is opened again", made.ok && made.proven && /Checked: the saved file/.test(made.text), made);
  const file = made.links[0].path;
  const set = await does("edit_excel", { path: file, operations: [{ op: "set", cell: "B2", value: 1500 }, { op: "add_row", values: ["Coffee", 20.5] }] });
  is("cells that were written are found", set.ok && set.proven, set);
  const src = set.links[0].path;
  const none = await does("edit_excel", { path: src, operations: [{ op: "update", where_column: "Item", where_value: "Sugar", set: { Price: 9 } }] });
  is("nothing changed is no success", !none.ok && !none.proven && /NOT done.*exactly the same as before/.test(none.text), none);
  const look = await does("edit_excel", { path: src, operations: [{ op: "style", range: "A1:B4", border: true, bold: true, fill: "#FFFF00" }] });
  is("only the look changed: it counts", look.ok && look.proven, look);
  const doc = await does("write_report", { filename: "letter", title: "Letter", content: "Dear Sir,\n\nI write to you about the water of the village, which is cut every evening.\n\nThe meeting is on Monday." });
  is("a document is opened again", doc.ok && doc.proven, doc);
  const w = doc.links.find((l) => /\.docx$/.test(l.path))!.path;
  const word = await does("edit_word", { path: w, replacements: [{ find: "Monday", replace: "Friday" }] });
  is("a word was replaced", word.ok && word.proven, word);
  const hole = await does("write_report", { filename: "hole", title: "Letter", content: "Dear Sir,\n\nI ask for a leave of three days.\n\n[Your Name]" });
  is("a hole left in the letter is told at once", hole.ok && !hole.proven && /to put right now[^]*placeholder/.test(hole.text), hole);
  const at = Date.now(), p = workPath("resultats/broken.xlsx");
  fs.mkdirSync(path.dirname(p), { recursive: true });
  is("a file that is not there", (await prove("x", {}, { text: "Saved", links: [p] }, { at })).failed);
  fs.writeFileSync(p, "PK not an Excel file");
  is("a file that does not open", (await prove("x", {}, { text: "Saved", links: [p] }, { at })).failed);
  fs.writeFileSync(p.replace(".xlsx", ".pdf"), "%PDF-1.4 cut in the mid");
  is("a PDF that is cut", (await prove("x", {}, { text: "Saved", links: [p.replace(".xlsx", ".pdf")] }, { at })).failed);

  const chat = async (content: string) => { got = []; reviews = 0; return fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { model: "fake:1b", planFirst: false }, session: `v${Math.random()}`, messages: [{ role: "user", content }] }) }).then((r) => r.text()); };
  next = [call("create_spreadsheet", { name: "v.xlsx", columns: ["Village", "Families"], rows: [["Ait Test", 41]] }), { content: "The file is made." }];
  const said = await chat("make an excel file with the village Ait Test, 41 families");
  is("no second reading by the model", !reviews && got.length === 2 && /The file is made/.test(said), { reviews, got: got.length });
  is("the model reads the check with the result", /Checked: the saved file/.test(JSON.stringify(got[1].messages.at(-1))), got[1].messages.at(-1));
  next = [call("write_report", { filename: "l", title: "Letter", content: "Dear Sir,\n\nI ask for a leave.\n\n[Your Name]" }), call("write_report", { filename: "l", title: "Letter", content: `Dear Sir,\n\n${"I ask for a leave of three days for a family matter, and my work is ready. ".repeat(8)}\n\nSami Test` }), { content: "The letter is ready." }];
  await chat("write a letter to my director to ask for a leave, my name is Sami Test");
  is("a hole is filled at the next step", /placeholder/.test(JSON.stringify(got[1]?.messages.at(-1))) && !reviews, { reviews, m: got.map((g) => g.messages.at(-1)) });
} catch (e: any) {
  is("no error", false, e?.stack ?? String(e));
}
console.log(bad ? `${bad} BAD` : "all right");
fs.rmSync(box, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
