/** npx tsx scripts/test-work.ts: tables copied between sheets and files, and requests set with cron. */
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { OUT, UPLOADS, workPath } from "../server/config.ts";
import { edit_excel } from "../server/officeEdit.ts";
import { SCHEDULE_RE, WATCH_RE, runsOf, schedule_task } from "../server/extras.ts";
import { askIn } from "../server/folder.ts";
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
const id = `zz-${process.pid}`, A = path.join(UPLOADS, `${id}-a.xlsx`), B = path.join(UPLOADS, `${id}-b.xlsx`);
fs.mkdirSync(UPLOADS, { recursive: true });
const a = new ExcelJS.Workbook(), s = a.addWorksheet("Sales");
s.addRows([["Item", "Qty", "Price", "Total"], ["Pen", 2, 5, null], ["Book", 3, 20, null]]);
s.getCell("D2").value = { formula: "B2*C2", result: 10 }; s.getCell("D3").value = { formula: "B3*C3", result: 60 };
s.getRow(1).font = { bold: true }; s.getColumn(1).width = 33; s.mergeCells("A5:B5"); s.getCell("A5").value = "Note";
await a.xlsx.writeFile(A);
const b = new ExcelJS.Workbook(); b.addWorksheet("Year").addRows([["old", 1], ["old", 2]]); await b.xlsx.writeFile(B);
const run = async (file: string, op: object) => {
  const r = await edit_excel({ path: file, operations: [op as any] }), f = r.links?.[0], w = new ExcelJS.Workbook();
  if (f) await w.xlsx.readFile(path.isAbsolute(f) && fs.existsSync(f) ? f : workPath(f));
  if (f) made.add(path.isAbsolute(f) && fs.existsSync(f) ? f : workPath(f));
  return { text: r.text, w };
}, made = new Set<string>();
let r = await run(`uploads/${id}-a.xlsx`, { op: "copy_table", from_sheet: "Sales", to_sheet: "Copy" }), t = r.w.getWorksheet("Copy")!;
is("sheet to a new sheet: values, look, widths, joined cells, formulas", t && t.getCell("A3").value === "Book" && t.getCell("A1").font?.bold && t.getColumn(1).width === 33 && t.getCell("B5").isMerged && (t.getCell("D3").value as any)?.formula === "B3*C3" && r.w.getWorksheet("Sales")!.getCell("A2").value === "Pen", [r.text, t?.getCell("D3").value]);
r = await run(`uploads/${id}-b.xlsx`, { op: "copy_table", from_file: `uploads/${id}-a.xlsx`, from_sheet: "Sales", range: "A1:D3", to_sheet: "Year" }), t = r.w.getWorksheet("Year")!;
is("file to file, under what is there; formulas as results", t?.getCell("A1").value === "old" && t.getCell("A4").value === "Item" && t.getCell("D6").value === 60, [r.text, t?.getCell("D6").value]);
r = await run(`uploads/${id}-b.xlsx`, { op: "copy_table", from_file: `uploads/${id}-a.xlsx`, to_sheet: "Year", to_cell: "A1", range: "A1:B2" });
is("over filled cells: said", /written over/.test(r.text), r.text);
is("a missing sheet, a wrong range: said", /Sheets: Sales/.test(await run(`uploads/${id}-a.xlsx`, { op: "copy_table", from_sheet: "Nope", to_sheet: "x" }).then((x) => x.text, (e) => e.message)) && /not a range/.test(await run(`uploads/${id}-a.xlsx`, { op: "copy_table", range: "all", to_sheet: "x" }).then((x) => x.text, (e) => e.message)));
for (const f of [A, B, ...made]) if (path.basename(f).includes(id)) fs.rmSync(f, { force: true });

const at = (d: Date) => `${d.getDate()} ${d.getHours()}:${d.getMinutes()}`, from = new Date(2026, 5, 1, 9, 10);
const l = (c: string, n = 3) => { const x = runsOf(c, n, from); return typeof x === "string" ? x : x.map(at).join(", "); };
is("every half hour, the last work days", l("*/30 * * * *") === "1 9:30, 1 10:0, 1 10:30" && l("0 8 * * 1-5", 6) === "2 8:0, 3 8:0, 4 8:0, 5 8:0, 8 8:0, 9 8:0", [l("*/30 * * * *"), l("0 8 * * 1-5", 6)]);
is("too often, or no cron: said", /^ERROR/.test(l("* * * * *")) && /^ERROR/.test(l("soon")) && /^ERROR/.test(l("0 0 30 2 *")), [l("* * * * *"), l("soon"), l("0 0 30 2 *")]);
for (const q of ["check the page every 30 minutes", "make a cron job for the report", "every day at 8 make the report"]) is(`a time: ${q}`, SCHEDULE_RE.test(q));
for (const q of ["tell me when the price goes down", "keep an eye on this page"]) is(`to watch: ${q}`, WATCH_RE.test(q));
is("not a time: every row", !SCHEDULE_RE.test("color every row in blue") && !WATCH_RE.test("color every row in blue"));
if (process.platform !== "win32") {
  const x = await askIn.run(async () => ({ ok: false }), () => schedule_task({ action: "create", request: "look", every: "30 minutes" }));
  is("not Windows: said", /^ERROR/.test(x.text), x.text);
}
else {
  // Truly given to Windows, then taken away.
  const x = await askIn.run(async () => ({ ok: true }), () => schedule_task({ action: "create", request: "look", every: "30 minutes" })), task = /\bt[0-9a-f]{6}\b/.exec(x.text)?.[0];
  if (/not the portable/.test(x.text)) console.log("     (no bin/node here: not given to Windows)");
  else is("Windows takes the times of a cron, and gives them back", task && /^Removed/.test((await schedule_task({ action: "delete", id: task })).text), x.text);
}
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
