/** npx tsx scripts/test-fast.ts: the helper of Excel stays between two requests and lets go of the workbook; each second of a request is counted once; a table goes to another sheet in one turn. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, WORK } from "../server/config.ts";
import { loaded, newClock, timed, took } from "../server/clock.ts";
import { type Did, forExcel, onExcel, setHand } from "../server/excelLive.ts";
import { askIn } from "../server/folder.ts";
import { Hand } from "../server/windows.ts";

let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(WORK, { recursive: true });

// ---- the clock
await (async () => {
  newClock();
  const from = Date.now();
  await timed("tools", async () => { await wait(200); await timed("model", async () => { await wait(300); }); await timed("windows", () => wait(150)); });
  await timed("model", async () => { await wait(500); loaded(400); });
  await wait(150);
  const line = took(Date.now() - from) ?? "", s = (n: string) => Number(new RegExp(`${n} ([\\d.]+) s`).exec(line)?.[1] ?? -1), near = (a: number, b: number) => Math.abs(a - b) <= 0.15;
  is("each second is counted once", near(s("tools"), 0.2) && near(s(", AI"), 0.4) && near(s("loading the AI"), 0.4) && near(s("Windows"), 0.15) && near(s("other"), 0.15) && /AI [\d.]+ s \(2 times\)/.test(line), line);
})();
is("nothing is counted outside a request", await timed("model", async () => 5) === 5);

// ---- which requests are for the workbook in front
for (const t of ["copy the table to another sheet", "copy this to Sheet2 and open it", "copy column Word to another sheet", "copie ces cellules dans l'autre feuille", "انسخ الجدول إلى ورقة أخرى"]) is(`for the workbook: ${t}`, forExcel(t));
for (const t of ["open my sheet in google", "copy the sheet to word", "send this sheet by email", "open the workbook stock"]) is(`not for it: ${t}`, !forExcel(t));

// ---- the helper that stays
const shell = process.platform === "win32" ? "powershell.exe" : "pwsh";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih fast ")), script = path.join(dir, "excel.ps1");
fs.writeFileSync(script, fs.readFileSync(path.join(DATA_DIR, "apps", "excel.ps1"), "utf-8").replace(/#region attach[\s\S]*?#endregion/, () => `Add-Type -TypeDefinition ([IO.File]::ReadAllText('${path.resolve("scripts/fake-excel.cs").replace(/'/g, "''")}'))\nfunction Attach($w) { return ($global:books = New-Object FWindow) }\nfunction SideBySide($all) { }`));
if (!spawnSync(shell, ["-NoProfile", "-c", "1"]).error) {
  const h = new Hand(shell, ["-NoProfile", "-NonInteractive", ...(process.platform === "win32" ? ["-ExecutionPolicy", "Bypass"] : []), "-File", script]);
  const ask = async (steps: object[]) => { const t = Date.now(), r = await h.ask(JSON.stringify({ window: "1", steps })); return { did: [JSON.parse(r!).results].flat() as Did[], ms: Date.now() - t }; };
  is("started before it is needed", (await ask([])).did.length === 0);
  const look = { do: "look", rows: 40, cols: 24 };
  const a = await ask([look]), b = await ask([look, { do: "copy_to", range: "A1:D4", to_sheet: "نسخة" }]), c = await ask([{ do: "read", sheet: "Nowhere", range: "A1" }]), d = await ask([look]);
  is("several requests, one start", a.did[0]?.ok && b.did.length === 2 && b.did[1].ok && /نسخة/.test(b.did[1].name ?? "") && d.did[0]?.ok, [a, b, d]);
  is("a step that fails does not end it", c.did[0]?.ok === false, c);
  is(`the later ones are quick (${a.ms}, ${b.ms}, ${d.ms} ms)`, b.ms < 1500 && d.ms < 1000);
  h.end();
}
fs.rmSync(dir, { recursive: true, force: true });

// ---- copy to another sheet: one turn of the model, and no new file
const one: Did = { do: "look", ok: true, book: "sales.xlsx", active: "Data", selection: "B2", books: [], sheets: [{ name: "Data", used: "A1:B3", locked: false, hidden: false, tables: [] }, { name: "Other", used: "A1", locked: false, hidden: false, tables: [] }], cells: { row: 1, col: 1, rows: 3, cols: 2, values: [["City", "Qty"], ["Rabat", 2], ["Fes", 3]], formulas: [["City", "Qty"], ["Rabat", 2], ["Fes", 3]] } };
async function tries(ask: string, answers: object[]) {
  const steps: any[] = [];
  let turns = 0;
  setHand(async (a) => { steps.push(...a.steps); return a.steps.map((s: any) => (s.do === "look" ? one : { do: s.do, ok: true, count: 0, name: "sales.xlsx, sheet Other" })); });
  const r = await askIn.run(async () => ({ ok: true }), () => onExcel({ ask, before: "", lang: "en", picture: false, online: "", model: async () => answers[Math.min(turns++, answers.length - 1)], say: () => {} } as any, { id: "1", title: "sales.xlsx - Excel", program: "excel", front: true }));
  return { text: r?.text, turns, did: steps.map((s) => s.do).join(), last: steps.filter((s) => s.do === "copy_to").at(-1), copies: steps.filter((s) => s.do === "copy_to").length };
}
const good = { here: true, done: true, say: "Copied to Other.", steps: [{ do: "copy_to", range: "A1:B3", to_sheet: "Other" }] };
const q = await tries("copy the table to the other sheet", [good]);
is("copied in one turn, nothing looked at again", q.text === "Copied to Other." && q.turns === 1 && q.did === "look,copy,copy_to", q);
const n = await tries("copy the table to the other sheet", [{ ...good, steps: [{ do: "copy_to", range: "A1:B3", to_book: "new", to_sheet: "Other" }] }, good]);
is("a new file nobody asked for is not made", n.copies === 1 && !n.last.to_book && n.turns === 2, n);
const f = await tries("copy this sheet to a new file", [{ ...good, steps: [{ do: "copy_to", to_book: "new", to_sheet: "Data" }] }]);
is("  asked for, it is", f.last?.to_book === "new" && f.turns === 1, f);
const m = await tries("copy the table to the other sheet and make the titles bold", [{ ...good, steps: [...good.steps, { do: "format", sheet: "Other", range: "A1:B1", bold: true }] }]);
is("two things asked, two done: no second look", m.turns === 1, m);
const h = await tries("copy the table to the other sheet and make the titles bold", [good, { ...good, steps: [{ do: "format", sheet: "Other", range: "A1:B1", bold: true }] }]);
is("two asked, one done: the other one is not forgotten", h.turns === 2 && /format$/.test(h.did), h);
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
