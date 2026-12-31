/** npx tsx scripts/test-excel.ts: a request over an open workbook is done in it; what holds something is asked first; every step of data/apps/excel.ps1, on a stand-in for Excel. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, WORK } from "../server/config.ts";
import { type Did, putsRight, checked, doubts, excelInFront, filled, forExcel, goesOnInExcel, onExcel, setHand } from "../server/excelLive.ts";
import { type Question, askIn } from "../server/folder.ts";
import { directWeb } from "../server/toolHints.ts";
import { setPc } from "../server/windows.ts";

fs.mkdirSync(WORK, { recursive: true });
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
for (const t of ["add a total under this", "sort by price", "ajoute une colonne TVA", "احسب المجموع", "how much is the average", "make the headers bold", "رتب حسب المدينة", "surligne les doublons"]) is(`for the workbook: ${t}`, forExcel(t));
for (const t of ["i mean to stock.xlsx", "no, i meant the left one", "je veux dire l'autre", "لا، أقصد الثاني"]) is(`puts right: ${t}`, putsRight(t));
for (const t of ["what does it mean", "note this", "no", "another column please"]) is(`does not: ${t}`, !putsRight(t));
for (const t of ["play a song", "open gmail and write to Sara", "make a powerpoint of this table", "hi", "what is the weather here"]) is(`not for the workbook: ${t}`, !forExcel(t));
const why = (x: object) => { const c = checked(x); return typeof c === "string" ? c : ""; };
is("the sheet inside a range is understood", (checked({ do: "read", range: "'My data'!$b$2:c4" }) as any).sheet === "My data" && (checked({ do: "read", range: "'My data'!$b$2:c4" }) as any).range === "$B$2:C4", checked({ do: "read", range: "'My data'!$b$2:c4" }));
is("a phone number keeps its zero, a formula stays one", JSON.stringify((checked({ do: "write", range: "A1", values: [["0612345678", 5, "=A2+1", "-5"]] }) as any).values) === `[["'0612345678",5,"=A2+1","-5"]]`);
is("nothing goes outside the workbook", [{ do: "formula", range: "A1", formula: '=WEBSERVICE("http://x")' }, { do: "write", range: "A1", values: [["='C:\\x\\[a.xlsx]S'!A1"]] }, { do: "compute", formula: "=cmd|'/c calc'!A0" }, { do: "formula", range: "A1", formula: 'hyperlink("x")' }].every((x) => /outside/.test(why(x))));
is("what cannot be is said", /range/.test(why({ do: "format", range: "all" })) && /unknown/.test(why({ do: "print" })) && /whole column/.test(why({ do: "formula", range: "D:D", formula: "=1" })) && /needs column/.test(why({ do: "sort" })));

// ---- the script itself, with the stand-in in place of the part that finds Excel
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih excel ")), script = path.join(dir, "excel.ps1");
const real = fs.readFileSync(path.join(DATA_DIR, "apps", "excel.ps1"), "utf-8"), part = /#region attach[\s\S]*?#endregion/;
is("the script has its part that finds Excel", part.test(real));
fs.writeFileSync(script, real.replace(part, () => `Add-Type -TypeDefinition ([IO.File]::ReadAllText('${path.resolve("scripts/fake-excel.cs").replace(/'/g, "''")}'))\nfunction Attach($w) { return (New-Object FWindow) }\nfunction SideBySide($all) { [Console]::Error.WriteLine('XL side ' + $all.Count) }`));
const shell = process.platform === "win32" ? "powershell.exe" : "pwsh";
function run(steps: object[]): { did: Did[]; log: string } {
  const file = path.join(dir, "steps.json");
  fs.writeFileSync(file, JSON.stringify({ window: "1", steps }));
  const r = spawnSync(shell, ["-NoProfile", "-NonInteractive", ...(process.platform === "win32" ? ["-ExecutionPolicy", "Bypass"] : []), "-File", script], { env: { ...process.env, NABIH_STEPS_FILE: file }, encoding: "utf-8" });
  try { return { did: JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))).results, log: r.stderr }; } catch { console.log((r.stdout + r.stderr).slice(0, 1500)); return { did: [], log: "" }; }
}
const LOOK = { do: "look", rows: 40, cols: 24 };
if (!spawnSync(shell, ["-NoProfile", "-c", "1"]).error) {
  // Windows has PowerShell 5.1, which reads less than the one this may run on.
  const old = spawnSync(shell, ["-NoProfile", "-NonInteractive", ...(process.platform === "win32" ? ["-ExecutionPolicy", "Bypass"] : []), "-File", path.resolve("scripts/ps51.ps1"), path.join(DATA_DIR, "apps")], { encoding: "utf-8" });
  is("the scripts can be read by the PowerShell of Windows", /found 0/.test(old.stdout), old.stdout + old.stderr);
  const a = run([LOOK, { do: "read", range: "B2", rows: 5, cols: 5 }, { do: "count", range: "A1:D4" }, { do: "count", range: "F1:F9" }, { do: "compute", formula: "=SUM(B2:B4)" }, { do: "compute", formula: "=BAD()" }, { do: "compute", formula: "=CELL" }]);
  const c = a.did[0]?.cells;
  is("the workbook is read: sheets, selection, dates, Arabic, a formula", a.did[0]?.book === "sales.xlsx" && a.did[0].sheets?.length === 2 && a.did[0].sheets[1].locked && a.did[0].selection === "B2" && c?.values[1].join() === "Rabat,2,10.5,2026-03-01" && c.values[2][0] === "فاس" && c.values[3][3] === "" && c.formulas[3][2] === "=B4*2", a);
  is("one cell alone is a table of one", JSON.stringify(a.did[1]?.cells?.values) === "[[2]]", a.did[1]);
  is("cells that hold something are counted", a.did[2]?.count === 15 && a.did[3]?.count === 0, a.did.slice(2, 4));
  is("a result, an error, a cell", a.did[4]?.value === 60.5 && a.did[5]?.value === "#NAME?" && a.did[6]?.value === 2, a.did.slice(4));
  const b = run([{ do: "write", range: "F1", values: [["A", 1, true], ["'06", 2]] }, { do: "write", range: "F9", values: [["x"]] }, { do: "formula", range: "E2:E4", formula: "=B2*C2" }, { do: "formula", range: "E5", formula: "=BAD(1)" },
    { do: "format", range: "A1:E1", bold: true, fill: "#FFF2A8", color: "#C00000", number: "0%", align: "center", border: true, wrap: false, size: 12, fit: true }, { do: "highlight", range: "B2:B4", when: "greater", value: "3", fill: "#FFF2A8" }, { do: "highlight", range: "A2:A4", when: "duplicate", fill: "#FFF2A8" },
    { do: "sort", range: "A1:D4", column: "B", down: true }, { do: "filter", range: "A1:D4", column: "A", value: "Rabat" }, { do: "filter" }, { do: "table", range: "A1:D4" }, { do: "chart", range: "A1:B4", kind: "pie", title: "T" }, { do: "replace", range: "A1:A4", find: "Rabat", value: "Fes" }, { do: "clear", range: "D2:D4" },
    { do: "insert", range: "A3:A4" }, { do: "delete", range: "C1", columns: true }, { do: "add_sheet", name: "Sum" }, { do: "write", sheet: "Sum", range: "A1", values: [["=1+1"]] }, { do: "rename_sheet", sheet: "Sum", name: "Total" }, { do: "delete_sheet", sheet: "Total" }, { do: "show", range: "A1" }, { do: "copy", file: path.join(dir, "نسخة copy.xlsx") }]);
  is("every step works", b.did.length === 22 && b.did.every((d) => d.ok), b.did.filter((d) => !d.ok));
  is("written in its cells, short rows too", b.did[0]?.range === "F1:H2" && b.did[0].cells?.values[0].join() === "A,1,true" && b.did[1]?.range === "F9", b.did.slice(0, 2));
  is("a formula fills its range, its error is seen", b.did[2]?.range === "E2:E4" && b.did[2].cells?.values.flat().join() === "42,42,42" && b.did[3]?.cells?.values[0][0] === "#NAME?", b.did.slice(2, 4));
  for (const l of ["borders A1:E1 line 1 weight 2 color 0", "sort A1:D4 by B1:B4 order 2 head 1", "filter 1 Rabat", "chart 5", "data A1:B4", "insert rows A3:A4", "delete columns C1", "rule 5 3", "rule duplicate", "deleted, alerts False", "table A1:D4"]) is(`Excel was asked: ${l}`, b.log.includes(l), b.log);
  const h = run([{ do: "write", range: "A5", values: [["rabat ", 7, 1, 1], ["Rabat centre", 1, 1, 1], ["RABAT", 3, 1, 1]] }, { do: "highlight", range: "A1:D7", column: "A", when: "equal", value: "Rabat", fill: "#FFF2A8" }, { do: "highlight", range: "A:D", column: "A", when: "equal", value: "فاس", fill: "#FFF2A8" }, { do: "highlight", range: "A1:D7", column: "A", when: "equal", value: "centre", fill: "#FFF2A8" }, { do: "highlight", range: "A1:D7", column: "B", when: "greater", value: "4", fill: "#FFF2A8" }, { do: "highlight", range: "A1:D7", column: "B", when: "duplicate", fill: "#FFF2A8" }, { do: "highlight", range: "A1:D7", column: "A", when: "equal", value: "Oujda", fill: "#FFF2A8" }]);
  is("whole rows are coloured where a column holds the word", h.did.slice(1, 6).map((d) => d.count).join() === "3,1,1,2,2" && ["fill A2:D2 ", "fill A5:D5 ", "fill A7:D7 ", "fill A3:D3 ", "fill A6:D6 "].every((x) => h.log.includes(x)) && !h.log.includes("fill A1:"), [h.did, h.log]);
  is("  no such row: said, not told as done", h.did[6]?.ok === false && /no row has that/.test(h.did[6].why ?? ""), h.did[6]);
  const s = run([{ do: "write", range: "A5", values: [["rabat ", 7, 1, 1], ["x/y:z", 1, 1, 1]] }, { do: "split", range: "A1:D6", column: "A" }, { do: "read", sheet: "Rabat", range: "A1:D9", rows: 9, cols: 4 }, { do: "read", sheet: "Agadir", range: "A1:D2", rows: 9, cols: 4 }, { do: "read", range: "A1:D6", rows: 9, cols: 4 }]);
  is("a sheet for each city, with all its rows", /^4 sheets, 5 rows: Rabat \(2\), .*, Agadir \(1\), x y z \(1\)$/.test(s.did[1]?.name ?? "") && s.did[2]?.cells?.values.slice(0, 4).map((l) => l[1]).join() === "Qty,2,7,", [s.did, s.log]);
  is("its formulas become their results, the first sheet stays", s.did[3]?.cells?.formulas[1][2] === 42 && s.did[4]?.cells?.values.length === 6 && s.log.includes("Data: activate"), [s.did[3], s.log]);
  const s2 = run([{ do: "add_sheet", name: "Rabat" }, { do: "split", range: "A1:D4", column: "A" }, { do: "read", sheet: "Rabat", range: "A1:B2", rows: 5, cols: 5 }]);
  is("an empty sheet of that name is filled, not doubled", s2.did.every((d) => d.ok) && !/\(2\)/.test(s2.did[1]?.name ?? "") && s2.did[2]?.cells?.values[1][1] === 2, s2.did);
  const s1 = run([{ do: "split", range: "A1:D2", column: "A" }, LOOK]);
  is("one value only: said, nothing is made", s1.did.length === 1 && /one value only/.test(s1.did[0].why ?? ""), s1.did);
  const cp = run([LOOK, { do: "copy_to", range: "A1:D4", to_sheet: "Copy" }, { do: "read", sheet: "Copy", range: "A1:D4", rows: 9, cols: 4 }, { do: "copy_to", range: "A1:B2", to_sheet: "Copy" }, { do: "copy_to", to_book: "stock", to_sheet: "Items" }, { do: "copy_to", book: "stock.xlsx", sheet: "Items", range: "A1:A2", to_sheet: "Data", to: "H1" }, { do: "copy_to", range: "A1:B4", to_book: "new" }, { do: "room", range: "A1:B2", to_sheet: "Data", to: "A3" }, { do: "room", range: "A1:B2", to_sheet: "Nope", to: "A3" }, { do: "copy", of: "stock.xlsx", file: path.join(dir, "stock copy.xlsx") }]);
  is("the other open workbook is told", cp.did[0]?.books?.length === 1 && cp.did[0].books[0].name === "stock.xlsx" && cp.did[0].books[0].sheets[0].used === "A1:A2", cp.did[0]?.books);
  is("a table is copied to a new sheet, made for it", cp.did[1]?.ok && /sheet Copy$/.test(cp.did[1].name ?? "") && cp.did[2]?.cells?.values[1][0] === "Rabat" && cp.did[2].cells.formulas[3][2] === "=B4*2", [cp.did.slice(1, 3), cp.log]);
  is("  again into it: under what is there", cp.did[3]?.range === "A6:B7", cp.did[3]);
  is("  to the other workbook, formulas as results", cp.did[4]?.ok && cp.did[4].range === "A4:D7" && cp.did[4].cells?.formulas[3][2] === 42, cp.did[4]);
  is("  from the other workbook to a chosen cell", cp.did[5]?.range === "H1:H2" && cp.did[5].cells?.values[1][0] === "Pen", cp.did[5]);
  is("  to a new workbook", cp.did[6]?.ok && /Book2, sheet Data/.test(cp.did[6].name ?? ""), cp.did[6]);
  is("  what is in the way is counted, nothing written", cp.did[7]?.count === 4 && cp.did[8]?.count === 0 && fs.existsSync(path.join(dir, "stock copy.xlsx")), cp.did.slice(7));
  process.env.FAKE_TOWNS = "1";
  const mt = run([LOOK, { do: "match", key: "city", column: "Price", to_book: "stock" }, { do: "read", book: "stock.xlsx", sheet: "Rabat", range: "A1:D3", rows: 9, cols: 9 }, { do: "read", book: "stock.xlsx", sheet: "فاس", range: "A1:D3", rows: 9, cols: 9 }, { do: "match_room", key: "City", column: "Qty", to_book: "list.xlsx" },
    { do: "match", key: "A", column: "B", to_book: "list.xlsx", to_sheet: "All" }, { do: "read", book: "list.xlsx", range: "A1:D6", rows: 9, cols: 9 }, { do: "match", book: "list.xlsx", sheet: "All", key: "city", column: "N", to_sheet: "Data" }, { do: "read", range: "A1:E4", rows: 9, cols: 9 }]);
  is("the other workbook is seen inside, and which one is on the right", mt.did[0]?.left === 640 && mt.did[0].books?.[0].left === 0 && mt.did[0].books[0].cells?.values[0].join() === "Area,Note", mt.did[0]);
  is("each sheet named after a town gets its own value", mt.did[1]?.ok && mt.did[1].count === 2 && mt.did[2]?.cells?.values.slice(0, 2).map((l) => l.join()).join("|") === "Area,Note,Price,|9,,10.5," && mt.did[3]?.cells?.values[1][2] === 8 && [mt.did[1].missing].flat().join() === "Oujda", [mt.did.slice(1, 4), mt.log]);
  is("  its look is the one of the column beside it", mt.log.includes("Rabat: look B1:B2 to C1:C2"), mt.log);
  is("  a list under a heading: written beside each name, the others left as they are", mt.did[4]?.count === 1 && mt.did[5]?.count === 2 && mt.did[6]?.cells?.values.slice(2).map((l) => l[2]).join() === "Qty,2,,1" && [mt.did[5].missing].flat().join() === "Tangier", mt.did.slice(4, 7));
  is("  and from the other workbook into this one", mt.did[7]?.ok && mt.did[8]?.cells?.values.map((l) => l[4]).join() === "N,1,,3", mt.did.slice(7));
  const mx = [{ key: "City", column: "Tax", to_book: "stock" }, { key: "Qty", column: "Price", to_book: "stock" }, { key: "City", column: "Qty", to_sheet: "Locked", to_book: "sales.xlsx" }].map((x) => run([{ do: "match", ...x }]).did[0]);
  is("  no such column, no such name: said, with what there is", /no column 'Tax'.*City, Qty, Price, Date/.test(mx[0]?.why ?? "") && /none of the names/.test(mx[1]?.why ?? "") && mx[2]?.ok === false, mx);
  const ga = run([{ do: "gather", source: true, to_sheet: "Together" }, { do: "read", sheet: "Together", range: "A1:Z9", rows: 9, cols: 9 }, { do: "gather", to_sheet: "Together" }]);
  is("the tables of three workbooks in one sheet, same titles together", ga.did[0]?.ok && ga.did[0].count === 7 && ga.did[1]?.cells?.values[0].slice(0, 8).join() === "Source,City,Qty,Price,Date,Area,Note,N" && ga.did[1].cells.values.slice(1).map((l) => l[0]).join().startsWith("sales,sales,sales,stock,list") && ga.did[1].cells.values[7][2] === 77, [ga.did, ga.log]);
  is("  never over a sheet that holds something", ga.did[2]?.ok === false && /holds something/.test(ga.did[2].why ?? ""), ga.did[2]);
  const gs = run([{ do: "gather", books: ["stock"], every: true, to_book: "new", to_sheet: "Towns", source: true }]);
  is("  all the sheets of one, in a new workbook", gs.did[0]?.count === 3 && /Book2, sheet Towns: Rabat \(1\)/.test(gs.did[0].name ?? ""), gs);
  const cm = run([{ do: "compare", to_book: "list.xlsx" }, { do: "compare", key: "City", to_book: "list.xlsx", fill: "#FFF2A8" }, { do: "compare", to_book: "stock.xlsx" }]);
  is("two tables compared by name: what differs, what is only in one", cm.did[0]?.count === 2 && /^Agadir \/ Qty: 1 -> 77$/m.test([cm.did[0].changed].flat().join("\n")) && [cm.did[0].first].flat().join() === "فاس" && [cm.did[0].second].flat().join() === "Tangier", cm.did[0]);
  is("  coloured when asked", cm.did[1]?.ok && cm.log.includes("fill C6 ") && cm.log.includes("fill A5:C5 "), [cm.did[1], cm.log]);
  is("  nothing in common: said, with the titles", cm.did[2]?.ok === false && /no column of names/.test(cm.did[2].why ?? ""), cm.did[2]);
  const op = run([{ do: "open_book", name: "sales north" }, { do: "write", book: "sales north.xlsx", range: "C1", values: [["New"]] }, { do: "add_sheet", book: "sales north", name: "Extra" }, { do: "side_by_side" }, { do: "close_book", book: "sales north" }, { do: "open_book", name: "sales" }]);
  is("a workbook is opened by its name, no macro runs, worked in, closed", op.did.slice(0, 5).every((d) => d.ok) && op.log.includes("opened sales north.xlsx macros 3") && op.did[1]?.cells?.values[0][0] === "New" && op.log.includes("closed sales north.xlsx") && op.log.includes("side 4"), op);
  const og = run([{ do: "open_book", name: "ghost" }]), ow = run([{ do: "open_book", name: "sale" }]), ov = run([{ do: "save" }]);
  is("  open already: that one; not found, or several: said", op.did[5]?.ok && op.did[5].name === "sales.xlsx" && /no workbook/.test(og.did[0]?.why ?? "") && /several files/.test(ow.did[0]?.why ?? ""), [op.did[5], og, ow]);
  is("  never saved without a place", /no place on the disk/.test(ov.did[0]?.why ?? ""), ov);
  delete process.env.FAKE_TOWNS;
  const cx = run([{ do: "copy_to", to_book: "ghost.xlsx", to_sheet: "A" }]), cy = run([{ do: "copy_to", to_sheet: "Locked", range: "F1:G2" }]);
  is("  not open, or empty: said", /not open/.test(cx.did[0]?.why ?? "") && /empty/.test(cy.did[0]?.why ?? ""), [cx.did, cy.did]);
  is("the copy is there", fs.existsSync(path.join(dir, "نسخة copy.xlsx")));
  const e = run([{ do: "write", sheet: "Locked", range: "A1", values: [["x"]] }, LOOK]), n = run([{ do: "read", sheet: "Nope" }]);
  is("a failure is told and stops the rest", e.did.length === 1 && /protected/.test(e.did[0].why ?? "") && /no sheet 'Nope'/.test(n.did[0]?.why ?? ""), [e.did, n.did]);
  if (process.platform === "win32") {
    // The true script, on a window that is not Excel's: its part that finds Excel is right, and says so.
    const file = path.join(dir, "steps.json");
    fs.writeFileSync(file, JSON.stringify({ window: "1", steps: [LOOK] }));
    const t = spawnSync(shell, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(DATA_DIR, "apps", "excel.ps1")], { env: { ...process.env, NABIH_STEPS_FILE: file }, encoding: "utf-8" });
    is("a window without a workbook is told", /Protected View/.test(t.stdout), t.stdout + t.stderr);
  }
} else console.log("(no PowerShell here: the script is not tried)");

// ---- the work, with a model that is told what to say
setPc(async () => []);
const win = { id: "1", title: "sales.xlsx - Excel", program: "excel", front: true } as any;
const sheet: Did = { do: "look", ok: true, book: "sales.xlsx", active: "Data", selection: "B2", sheets: [{ name: "Data", used: "A1:B4", locked: false, hidden: false, tables: [] }], cells: { row: 1, col: 1, rows: 4, cols: 2, values: [["City", "Qty"], ["Rabat", 2], ["Fes", 5], ["Agadir", 1]], formulas: [["City", "Qty"], ["Rabat", 2], ["Fes", 5], ["Agadir", 1]] } };
let steps: any[] = [], full = 0, fail = "", asked: Question[] = [], prompts: string[] = [];
setHand(async (a) => { steps.push(...a.steps); return a.steps.map((s: any) => (s.do === "look" ? sheet : s.do === "count" ? { do: s.do, ok: true, count: full } : s.do === "compute" ? { do: s.do, ok: true, value: 8 } : s.formula === fail && fail ? { do: s.do, ok: true, range: s.range, cells: { row: 5, col: 2, rows: 1, cols: 1, values: [["#NAME?"]], formulas: [[s.formula]] } } : { do: s.do, ok: true, range: s.range })); });
const go = (answers: any[], yes = true) => { steps = []; asked = []; prompts = []; let i = 0; return askIn.run(async (q) => (asked.push(q), { ok: yes }), () => onExcel({ ask: "do it", before: "", lang: "en", picture: false, online: "", say: () => {}, model: async (p) => (prompts.push(p), answers[Math.min(i++, answers.length - 1)]) }, win)); };
const sum = { do: "formula", range: "B5", formula: "=SUM(B2:B4)" };
let r = await go([{ here: true, steps: [sum], done: true, say: "The total is in B5." }]);
is("empty cells: done without a question, a copy first", r?.text === "The total is in B5." && !asked.length && /before Nabih/.test(r.copy ?? "") && steps.map((s) => s.do).join() === "look,count,copy,formula", [r, steps, asked]);
is("the model sees the cells and the selection", /2\tRabat\t2/.test(prompts[0]) && /Selected by the user: B2/.test(prompts[0]), prompts[0]?.slice(0, 900));
full = 3; r = await go([{ here: true, steps: [sum], done: true, say: "x" }], false);
is("full cells: asked; no means nothing changes", asked.length === 1 && /write over B5/.test(asked[0].detail) && r?.text === "Nothing was changed." && !steps.some((s) => s.do === "formula" || s.do === "copy"), [r, asked]);
full = 0; r = await go([{ here: true, steps: [{ do: "delete", range: "A2:A3" }], done: true, say: "Deleted." }]);
is("deleting is always asked", asked.length === 1 && asked[0].danger && /delete the rows of A2:A3/.test(asked[0].detail) && r?.text === "Deleted.", [r, asked]);
r = await go([{ here: true, steps: [{ do: "compute", formula: "SUM(B2:B4)" }], done: true, say: "guess" }, { here: true, steps: [], done: true, say: "8 in all." }]);
is("a question is counted by Excel, nothing is copied or changed", r?.text === "8 in all." && !r.copy && /= 8/.test(prompts[1]), [r, prompts[1]?.slice(-400)]);
{ // Two workbooks side by side: what the user asked over them
  const towns = { ...sheet, book: "towns.xlsx", left: 700, books: [{ name: "taxes.xlsx", left: 0, active: "All", sheets: [{ name: "All", used: "A1:C9" }], cells: { row: 1, col: 1, rows: 9, cols: 3, values: [["Town", "Area", "tax"], ["Rabat", 4, 12]], formulas: [] } }] } as any;
  const keep = sheet.books; let put: any;
  Object.assign(sheet, towns);
  const ask = "i want you to use excel from left and copy colum tax into right excel so each town on right excel have its own tax value", one = { here: true, steps: [{ do: "match", book: "taxes.xlsx", sheet: "All", key: "Town", column: "tax", to_book: "towns.xlsx" }], done: true, say: "Each town has its tax now." };
  let ask2 = ask, before = "";
  const two = async (answers: any[]) => { steps = []; asked = []; prompts = []; let i = 0; return askIn.run(async (q) => (asked.push(q), { ok: true }), () => onExcel({ ask: ask2, before, lang: "en", picture: false, online: "", say: () => {}, model: async (p) => (prompts.push(p), answers[Math.min(i++, answers.length - 1)]) }, win)); };
  r = await two([one]); put = steps.find((s) => s.do === "match");
  is("two workbooks: done in one go, the AI sees both and which is left", r?.text === "Each town has its tax now." && prompts.length === 1 && put?.column === "tax" && put.sheet === "All" && /"taxes.xlsx", on the LEFT/.test(prompts[0]) && /"towns.xlsx", on the RIGHT/.test(prompts[0]) && /2\tRabat\t4\t12/.test(prompts[0]), [r, prompts.length, steps]);
  r = await two([{ here: true, steps: [{ do: "write", book: "taxes.xlsx", range: "D1", values: [["x"]] }, { do: "save", book: "taxes.xlsx" }], done: true, say: "Saved." }, { here: true, steps: [{ do: "write", book: "taxes.xlsx", range: "D1", values: [["x"]] }], done: true, say: "Written." }]);
  is("  saved only when the user says so; the other workbook is kept as it was first", r?.text === "Written." && !steps.some((s) => s.do === "save") && steps.some((s) => s.do === "copy" && s.of === "taxes.xlsx") && steps.find((s) => s.do === "count")?.book === "taxes.xlsx" && /taxes/.test(r.copy ?? ""), [r, steps]);
  r = await two([{ here: false, steps: [], done: true, say: "I do not see a tax column." }]);
  is("  it gives up: its reason is told, not \"no steps\"", /I do not see a tax column/.test(r?.text ?? ""), r);
  before = `User: ${ask}\nYou: I could not do it in Excel.`;
  for (const x of ["i mean to towns.xlsx", "i mean the other one", "أقصد الملف الآخر"]) {
    ask2 = x; r = await two([{ here: false, steps: [], done: true, say: "" }, one]);
    is(`  put right by the user, taken for something else: sent back, then done: ${x}`, r?.text === "Each town has its tax now." && /puts right the request/.test(prompts[0]), [r, prompts.length]);
    r = await two([{ here: true, steps: [], done: true, say: "What is the exact name of the Tax column in your source Excel file?" }, one]);
    is("    it asks for a column it can see: sent back too", r?.text === "Each town has its tax now." && prompts.length === 2 && /titles of the columns are above/.test(prompts[1]), [r, prompts.length]);
  }
  Object.assign(sheet, { book: "sales.xlsx", books: keep, left: undefined });
}
{
  // "color rows taht ahve …" and a small model that says only "highlight"
  const seen = { active: "Data", sheets: [{ name: "Data", used: "A1:D9", locked: false, hidden: false, tables: [] }], cells: { row: 1, col: 1, rows: 9, cols: 4, formulas: [], values: [["Commune", "النوع", "Qty", "x"], ["Agadir", "جماعة حضرية", 5, ""], ["Fes", "جماعة قروية", 9, ""], ["Rabat", "جماعة حضرية", 2, ""]] } } as any;
  const f = (x: object, ask: string) => checked(filled({ do: "highlight", ...x }, ask, seen)) as any, ask = "color rows taht ahve جماعة حضرية";
  for (const x of [{}, { range: "B:B", when: "equal" }, { range: "B1:B9", value: "جماعه حضريه" }, { range: "A1:D9", find: "جماعة حضرية", fill: "yellow" }]) { const s = f(x, ask); is(`left out by the model, found again: ${JSON.stringify(x)}`, s.column === "B" && s.value === "جماعة حضرية" && s.range === "A1:D9" && s.when === "equal", s); }
  is("  only the rows that were chosen", f({ range: "B2:B3" }, ask).range === "A2:D3", f({ range: "B2:B3" }, ask));
  is("  the cells alone when no row is asked", !f({ range: "B1:B9" }, "color جماعة حضرية").column && f({ range: "B1:B9" }, "color جماعة حضرية").value === '="جماعة حضرية"', f({ range: "B1:B9" }, "color جماعة حضرية"));
  is("  a number in the request", f({ range: "C1:C9", when: "greater" }, "color the rows above 4").value === "4" && f({ range: "C1:C9", when: "greater" }, "color the rows above 4").column === "C", f({ range: "C1:C9", when: "greater" }, "color the rows above 4"));
  is("  nothing to find it with: it is told how", /like value/.test(f({ range: "A1:D9" }, "color some rows")), f({ range: "A1:D9" }, "color some rows"));
}
{
  let i = 0; steps = []; prompts = [];
  const answers = [{ here: true, steps: [{ do: "format", range: "A1:B1", bold: true }], done: true, say: "Done." }, { here: true, steps: [{ do: "sort", range: "A1:B4", column: "B" }], done: true, say: "Bold titles, sorted by Qty." }];
  const two = await askIn.run(async () => ({ ok: true }), () => onExcel({ ask: "make the titles bold and sort by Qty", before: "", lang: "en", picture: false, online: "", say: () => {}, model: async (p: string) => (prompts.push(p), answers[Math.min(i++, 1)]) } as any, win));
  is("two things asked: the sheet is looked at again and the second one is done", two?.text === "Bold titles, sorted by Qty." && steps.map((s) => s.do).join() === "look,copy,format,look,sort" && /2\. sort by Qty/.test(prompts[1]), [two, steps.map((s) => s.do)]);
}
{
  const two = { ...sheet, books: [{ name: "stock.xlsx", sheets: [{ name: "Items", used: "A1:A2" }] }] };
  const ask = async (step: object, room = 0) => { steps = []; asked = []; prompts = []; setHand(async (a) => { steps.push(...a.steps); return a.steps.map((s: any) => (s.do === "look" ? two : { do: s.do, ok: true, count: room, name: "stock.xlsx, sheet Items" })); }); return askIn.run(async (q) => (asked.push(q), { ok: true }), () => onExcel({ ask: "copy the table to stock", before: "", lang: "en", picture: false, online: "", say: () => {}, model: async (p: string) => (prompts.push(p), { here: true, steps: [step], done: true, say: "Copied." }) } as any, win)); };
  const c1 = await ask({ do: "copy_to", range: "A1:B4", to_book: "stock.xlsx", to_sheet: "Items" });
  is("copied to the other workbook: the one that changes is kept as it was, nothing asked", c1?.text === "Copied." && !asked.length && steps.map((s) => s.do).join() === "look,copy,copy_to" && steps[1].of === "stock.xlsx" && /"stock\.xlsx" \(sheets: "Items" A1:A2\)/.test(prompts[0]), [c1, steps]);
  await ask({ do: "copy_to", range: "A1:B4", to_sheet: "Other", to: "C3" }, 5);
  is("  over cells that hold something: asked first", asked.length === 1 && /write over the cells at C3 \(Other\)/.test(asked[0].detail), asked);
  is("  the names are understood", (checked({ do: "copy_to", range: "[stock.xlsx]Items!A1:A2", to: "Data!H1" }) as any).book === "stock.xlsx" && (checked({ do: "copy_to", range: "A1", to: "Data!H1" }) as any).to_sheet === "Data" && /needs to_sheet/.test(why({ do: "copy_to", range: "A1:B2" })));
  for (const t of ["add a sheet and copy the table to it", "copy this from sheet1 to sheet2", "copie le tableau dans l'autre classeur"]) is(`for the workbook: ${t}`, forExcel(t));
  setHand(async (a) => { steps.push(...a.steps); return a.steps.map((s: any) => (s.do === "look" ? sheet : s.do === "count" ? { do: s.do, ok: true, count: full } : s.formula === fail && fail ? { do: s.do, ok: true, range: s.range, cells: { row: 5, col: 2, rows: 1, cols: 1, values: [["#NAME?"]], formulas: [[s.formula]] } } : { do: s.do, ok: true })); });
}
fail = "=SOMME(B2:B4)"; r = await go([{ here: true, steps: [{ ...sum, formula: fail }], done: true, say: "wrong" }, { here: true, steps: [sum], done: true, say: "Right." }]);
is("a formula that gives an error is put right", r?.text === "Right." && /GIVES #NAME\?/.test(prompts[1]), [r, prompts[1]?.slice(-300)]);
r = await go([{ here: true, steps: [], done: true, say: "I have added borders to the table." }, { here: true, steps: [{ do: "format", range: "A1:B4", borders: "all" }], done: true, say: "Borders added." }]);
is("said without a step: it is made to do it", r?.text === "Borders added." && r.copy && steps.some((s) => s.do === "format" && s.border === true) && /Nothing is changed/.test(prompts[1]), [r, steps]);
r = await go([{ here: true, steps: [{ do: "show", range: "A1" }], done: true, say: "Borders added." }]);
is("never said done when nothing changed", /could not do it/.test(r?.text ?? "") && !/added/i.test(r?.text ?? "") && !r?.copy, r);
r = await go([{ here: true, steps: [{ do: "format", range: "A1:B4" }], done: true, say: "Borders added." }, { here: true, steps: [{ do: "format", range: "A1:B4", border: true }], done: true, say: "Now." }]);
is("a look without anything in it is refused, then done", r?.text === "Now." && /needs what to change/.test(prompts[1]), [r, prompts[1]?.slice(-300)]);
r = await go([{ here: true, steps: [], done: true, say: "There are no duplicates." }]);
is("an answer without a change stays an answer", r?.text === "There are no duplicates.", r);
for (const t of ["its empty", "it's empty", "all blank", "c'est vide", "you sure", "are you sure?", "nothing changed", "it didn't work", "t'es sûr ?", "rien n'a changé", "واش متأكد", "do it again"]) is(`the work before is doubted: ${t}`, doubts(t) && goesOnInExcel(t));
is("another subject leaves the workbook", !goesOnInExcel("play a song") && !goesOnInExcel("thanks") && !doubts("add a total") && !doubts("delete the empty rows") && goesOnInExcel("in red"));
r = await askIn.run(async () => ({ ok: true }), () => { let i = 0; steps = []; prompts = []; return onExcel({ ask: "split it so each sheet have commune", before: "", lang: "en", picture: false, online: "", say: () => {}, model: async (p: string) => { prompts.push(p); if (!i++) JSON.parse('{"steps":[[1,2'); return { here: true, steps: [{ do: "split", range: "A1:B4", column: "A" }], done: true, say: "One sheet for each." }; } } as any, win); });
is("a cut answer is asked again, shorter", r?.text === "One sheet for each." && steps.some((x) => x.do === "split") && /was cut/.test(prompts[1]), [r, steps]);
r = await askIn.run(async () => ({ ok: true }), () => onExcel({ ask: "split", before: "", lang: "en", picture: false, online: "", say: () => {}, model: async () => JSON.parse("{[") } as any, win));
is("never an error of the program for the user", /too much for one go/.test(r?.text ?? "") && !/JSON/.test(r?.text ?? ""), r);
is("continue stays with the workbook, or the work", goesOnInExcel("continue") && forExcel("split it by commune") && directWeb("continue", "https://example.com/a") === null && directWeb("continue", "https://www.youtube.com/watch?v=x")?.name === "browser_do");
steps = []; prompts = []; let nth = 0; setPc(async () => []);
r = await askIn.run(async () => ({ ok: true }), () => onExcel({ ask: "you sure", before: "User: add borders\nYou: Borders added.", lang: "en", picture: false, online: "", say: () => {}, model: async (p: string) => (prompts.push(p), [{ here: true, steps: [], done: true, say: "Yes, it is there." }, { here: true, steps: [{ do: "format", range: "A1:B4", border: true }], done: true, say: "Done again." }][nth++]) } as any, win));
is("'you sure' does the work again", r?.text === "Done again." && steps.some((s) => s.do === "format") && /did not work/.test(prompts[0]), [r, steps]);
const { edit_excel } = await import("../server/officeEdit.ts"), XL = (await import("exceljs")).default, book = new XL.Workbook(), file = path.join(WORK, "resultats", "borders test.xlsx");
book.addWorksheet("S").addRows([["City", "Qty"], ["Rabat", 2], ["Fes", 5]]); fs.mkdirSync(path.dirname(file), { recursive: true }); await book.xlsx.writeFile(file);
const e1 = await edit_excel({ path: "resultats/borders test.xlsx", operations: [{ op: "style", borders: true }] as any }), back = new XL.Workbook(); await back.xlsx.readFile(file);
is("borders in a file: the whole table, black", back.worksheets[0].getCell("B3").border?.bottom?.color?.argb === "FF000000" && back.worksheets[0].getCell("A1").border?.top?.style === "thin", [e1.text, back.worksheets[0].getCell("B3").border]);
is("a style that changes nothing is an error", /needs what to change/.test(await edit_excel({ path: "resultats/borders test.xlsx", operations: [{ op: "style", range: "A1:B3" }] as any }).then((x) => x.text, (e) => String(e))));
fs.rmSync(file, { force: true });
// "add borders to excel": the file and the table are open in front, it never asks for them.
const lines = { here: true, steps: [{ do: "format", range: "A1:B4", border: true }], done: true, say: "Borders added." };
is("'add borders to excel' is for the workbook", forExcel("add borders to excel"));
for (const say of ["Please provide me with the name/path of the Excel file and the range (e.g., A1:F10) where you want to add the borders.", "Quel est le chemin du fichier Excel ?", "يرجى تزويدي بمسار ملف الإكسل"]) {
  r = await go([{ here: true, steps: [], done: true, say }, lines]);
  is(`it does not ask for what is open: ${say.slice(0, 30)}`, r?.text === "Borders added." && steps.some((x) => x.do === "format" && x.range === "A1:B4") && /used cells: A1:B4/.test(prompts[1]), [r, steps]);
}
const over = (ask: string, answers: any[]) => { steps = []; prompts = []; let i = 0; return askIn.run(async () => ({ ok: true }), () => onExcel({ ask, before: "", lang: "en", picture: false, online: "", say: () => {}, model: async (p: string) => (prompts.push(p), answers[Math.min(i++, answers.length - 1)]) } as any, win)); };
r = await over("add borders to excel", [{ here: false, steps: [], done: true, say: "" }, lines]);
for (const t of ["make it look professional", "put lines everywhere", "زوق هاد الجدول", "rends-le plus joli"]) is(`with Excel in front, it is for Excel: ${t}`, goesOnInExcel(t));
is("Excel is named: it is told that it is here", r?.text === "Borders added." && prompts.length === 2, [r, prompts.length]);
r = await over("see waht excel im opening in windiws and use that", [{ here: false, steps: [], done: true, say: "" }, lines]);
is("'see what Excel I have open and use that' is for the workbook", forExcel("see waht excel im opening in windiws and use that") && r?.text === "Borders added.", r);
r = await over("add borders to excel", [{ here: false, steps: [], done: true, say: "" }]);
is("Excel is named and the model never does it: said so, no endless round, never the usual tools", r && /could not/.test(r.text) && prompts.length <= 5, [r, prompts.length]);
is("a song is not for Excel: goes on as usual", (await over("how much is 5 dollars in dirham", [{ here: false, steps: [], done: true, say: "" }])) === null && prompts.length === 1, prompts.length);
{
  const talk = "User: add borders to the table\nYou: Please provide the file or document you want me to add the borders to. Which style?";
  const reply = (ask: string, answers: any[]) => { steps = []; prompts = []; let i = 0; return askIn.run(async () => ({ ok: true }), () => onExcel({ ask, before: talk, lang: "en", picture: false, online: "", say: () => {}, model: async (p: string) => (prompts.push(p), answers[Math.min(i++, answers.length - 1)]) } as any, win)); };
  is("'simple line' after a question goes to Excel", goesOnInExcel("simple line"));
  r = await reply("simple line", [{ here: false, steps: [], done: true, say: "" }, lines]);
  is("'simple line' does the request before it, in the open workbook", r?.text === "Borders added." && /answer to your last question/.test(prompts[0]) && prompts.length === 2, [r, prompts.length]);
  r = await reply("simple line", [{ here: true, steps: [], done: true, say: "Please provide the file or document you want me to add the simple line border to. Tell me its name." }, lines]);
  is("asking for the file is sent back", r?.text === "Borders added." && prompts.length === 2, [r, prompts.length]);
}
r = await over("which file has the most rows", [{ here: true, steps: [], done: true, say: "Rabat has the most." }]);
is("an answer is not taken for a question", r?.text === "Rabat has the most." && prompts.length === 1, [r, prompts.length]);
const { pcReady } = await import("../server/windows.ts");
setPc(async () => [{ do: "under", ok: true, windows: [{ id: "9", title: "Player", program: "player" }, { ...win }] }] as any);
is("Excel under something small is found when it is named, else not", pcReady() && (await excelInFront(undefined, "add borders to excel"))?.id === "1" && (await excelInFront(undefined, "delete this")) === null, pcReady());
setPc(async () => []);
is("not about the workbook: goes on as usual", (await go([{ here: false, steps: [], done: true, say: "" }])) === null);
fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
