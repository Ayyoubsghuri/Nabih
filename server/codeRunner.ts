/**
 * run_code: the agent writes JavaScript for any file or data task the fixed tools cannot do.
 *
 * The code runs in a worker thread inside a bare vm context: no require, no process, no fs, no network.
 * It reaches files only through the async helpers below, which run here in the server and refuse
 * any path outside the work folder. The worker is terminated after the time limit.
 */
import fs from "fs";
import path from "path";
import vm from "vm";
import { Worker } from "worker_threads";
import * as XLSX from "xlsx";
import { OUT, WORK, rel, safeName, workPath } from "./config.ts";
import { upTo, whole } from "./room.ts";
import { Cell, ToolOutput, loadFrame, rawExcel, read_document, studioBook, studioSheet, titleFor, writeDocx } from "./files.ts";
import { acronyms } from "./acronyms.ts";
import { asTable } from "./tables.ts";

const AR = /[\u0600-\u06FF]/;
const TEXT_EXT = new Set([".txt", ".md", ".json", ".csv", ".tsv", ".html", ".xml", ".svg"]);

export const CODE_HELP = `The code is the body of an async function: use await with every helper, and \`return\` a value to see it.
Paths are relative to the work folder (uploads/ = user's files). A bare file name is saved in resultats/.
- await readExcel(path, sheet?) -> {columns, rows, sheets}; rows are objects keyed by column name (also reads .csv, and the tables of a .docx / .pdf: readExcel(path, tableNumber))
- await writeExcel(path, rows, {columns?, sheet?}) or writeExcel(path, {"Sheet A": rows, "Sheet B": rows}) -> saved path
- await writeCsv(path, rows) ; await readText(path) ; await writeText(path, text)
- await readDocument(path) -> text of a PDF or Word file ; await writeWord(path, title, markdownBody)
- await listFiles(folder?) -> [{path, size}]
- await acronyms() -> [{acronym, french, arabic, note}]
- await show(rows, name?) opens a table in the File Studio
- console.log(...) prints; the output, the return value, errors and the files written come back to you.`;

// Runs inside the worker (CommonJS, eval mode). Kept as a string so the bundled server needs no extra file.
// Only strings cross between the sandbox and the worker, and the worker's own functions stay in closures
// created inside the sandbox, so sandboxed code cannot reach the worker's Function constructor or process.
const WORKER_SRC = `
const { parentPort, workerData } = require("worker_threads");
const vm = require("vm");
for (const k of ["binding", "_linkedBinding", "dlopen", "getBuiltinModule", "reallyExit", "kill", "chdir", "abort"]) {
  try { process[k] = undefined; } catch {}
}
let seq = 0;
const pending = new Map();
parentPort.on("message", (m) => {
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  if (m.error) p.reject(String(m.error)); else p.resolve(m.json);
});
function bridge(op, argsJson) {
  return new Promise((resolve, reject) => {
    if (typeof op !== "string" || typeof argsJson !== "string") return reject("bad call");
    const id = ++seq;
    pending.set(id, { resolve, reject });
    parentPort.postMessage({ type: "call", id, op, args: JSON.parse(argsJson) });
  });
}
function log(text) { parentPort.postMessage({ type: "log", text: typeof text === "string" ? text : "[?]" }); }
function done(json) { parentPort.postMessage({ type: "done", json: typeof json === "string" ? json : '{"ok":false,"e":"bad result"}' }); }

// A global created inside the sandbox (or without a prototype): no path back to the worker's realm.
const ctx = vm.createContext(vm.constants && vm.constants.DONT_CONTEXTIFY ? vm.constants.DONT_CONTEXTIFY : Object.create(null), { codeGeneration: { strings: false, wasm: false } });
const setup = vm.runInContext(\`(function (bridge, log, done, opsJson) {
  const J = JSON, S = String, E = Error;
  const fmt = (v) => { if (typeof v === "string") return v; try { const s = J.stringify(v); return s === undefined ? S(v) : s; } catch { return S(v); } };
  const out = (...a) => { log(a.map(fmt).join(" ")); };
  globalThis.console = { log: out, info: out, warn: out, error: out, table: out, debug: out };
  globalThis.print = out;
  for (const op of J.parse(opsJson)) {
    globalThis[op] = async (...a) => {
      let r;
      try { r = await bridge(op, J.stringify(a)); } catch (e) { throw new E(S(e)); }
      return r === undefined ? undefined : J.parse(r);
    };
  }
  globalThis.__finish = (ok, v, e) => {
    let s;
    try { s = ok ? J.stringify({ ok: true, u: v === undefined, v: v === undefined ? null : v }) : J.stringify({ ok: false, e: S(e) }); }
    catch (x) { s = J.stringify({ ok: false, e: "the returned value cannot be shown: " + S(x && x.message) }); }
    done(s);
  };
})\`, ctx);
setup(bridge, log, done, JSON.stringify(workerData.ops));
try {
  new vm.Script(
    "(async () => {\\n" + workerData.code.replace(/(^|\\n)([A-Za-z_$][\\w$]*\\([^\\n]*\\)\\s*;?\\s*)$/, "$1return await $2") + "\\n})().then((v) => __finish(true, v), (e) => __finish(false, null, e && e.stack ? e.stack : e));",
    { filename: "code.js", lineOffset: -1 }
  ).runInContext(ctx);
} catch (e) {
  done(JSON.stringify({ ok: false, e: e && e.stack ? String(e.stack) : String(e) }));
}
`;

type Rows = Array<Record<string, unknown> | unknown[]>;

/** Where a file written by the code goes: a bare name goes to resultats/. */
function outPath(p: unknown, ext: string): string {
  let s = String(p ?? "").trim();
  if (!s) s = `resultat${ext}`;
  if (!path.extname(s)) s += ext;
  const out = /[/\\]/.test(s) ? workPath(s) : path.join(OUT, safeName(s));
  if (out === WORK) throw new Error("give a file name");
  if (keep.has(path.resolve(out).toLowerCase())) {
    const { dir, name, ext: e } = path.parse(out);
    return path.join(dir, `${name}_2${e}`);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  return out;
}

function toMatrix(rows: Rows, columns?: string[]): { columns: string[]; matrix: Cell[][] } {
  const list = Array.isArray(rows) ? rows : [];
  const cell = (v: unknown): Cell =>
    v === undefined || v === null ? null : typeof v === "number" || typeof v === "boolean" ? v : typeof v === "object" ? JSON.stringify(v) : String(v);
  if (list.length && Array.isArray(list[0]) && !columns) {
    const [head, ...rest] = list as unknown[][];
    return { columns: head.map(String), matrix: rest.map((r) => r.map(cell)) };
  }
  let cols = columns?.map(String);
  if (!cols) {
    const seen = new Set<string>();
    for (const r of list) if (r && typeof r === "object" && !Array.isArray(r)) Object.keys(r).forEach((k) => seen.add(k));
    cols = [...seen];
  }
  const matrix = list.map((r) =>
    Array.isArray(r) ? r.map(cell) : cols!.map((c) => cell((r as Record<string, unknown>)?.[c]))
  );
  return { columns: cols, matrix };
}

function sheetOf(columns: string[], matrix: Cell[][]) {
  const aoa = [columns, ...matrix];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws["!cols"] = columns.map((c, i) => ({
    wch: Math.min(40, Math.max(8, String(c).length + 2, ...aoa.slice(1, 200).map((r) => String(r[i] ?? "").length + 2))),
  }));
  return ws;
}

function listFiles(folder = ""): Array<{ path: string; size: number }> {
  const root = workPath(folder);
  const out: Array<{ path: string; size: number }> = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith(".") || out.length >= 1000) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else out.push({ path: rel(p), size: fs.statSync(p).size });
    }
  };
  if (fs.existsSync(root)) walk(root);
  return out;
}

interface RunState {
  written: string[];
  studio?: Record<string, unknown>;
}

async function helper(op: string, a: unknown[], st: RunState): Promise<unknown> {
  const wrote = (p: string) => {
    if (!st.written.includes(p)) st.written.push(p);
    return rel(p);
  };
  switch (op) {
    case "readExcel":
    case "readCsv": {
      // A Word / PDF file: its largest table (or table number a[1]).
      const src = String(a[0] ?? "");
      const isDoc = /\.(docx|pdf)$/i.test(src);
      const f = loadFrame(isDoc ? await asTable(src, Number(a[1]) || 0) : src, isDoc ? "" : String(a[1] ?? ""));
      return { columns: f.columns, rows: f.rows, sheets: f.sheets, sheet: f.sheet };
    }
    case "writeExcel": {
      if (whole() && /\.(pptx?|docx?|pdf)$/i.test(String(a[0] ?? ""))) throw new Error(`writeExcel makes Excel files only, a name does not change that. For ${path.extname(String(a[0]))} use the tool ${/ppt/i.test(String(a[0])) ? "create_presentation" : "write_report"}`);
      const out = outPath(a[0], ".xlsx");
      const opts = (a[2] ?? {}) as { columns?: string[]; sheet?: string };
      const data = a[1];
      const sheets: Record<string, Rows> = Array.isArray(data) ? { [opts.sheet || "Sheet1"]: data as Rows } : ((data ?? {}) as Record<string, Rows>);
      const wb = XLSX.utils.book_new();
      let rtl = false;
      for (const [name, rows] of Object.entries(sheets)) {
        const { columns, matrix } = toMatrix(rows, Array.isArray(data) ? opts.columns : undefined);
        rtl ||= columns.some((c) => AR.test(c));
        XLSX.utils.book_append_sheet(wb, sheetOf(columns, matrix), safeName(name).slice(0, 31) || "Sheet1");
      }
      if (!wb.SheetNames.length) throw new Error("writeExcel: no rows given");
      if (rtl) wb.Workbook = { Views: [{ RTL: true }] };
      fs.writeFileSync(out, XLSX.write(wb, { type: "buffer", bookType: path.extname(out).toLowerCase() === ".csv" ? "csv" : "xlsx" }));
      if (/\.xlsx$/i.test(out)) rawExcel.add(out);
      return wrote(out);
    }
    case "writeCsv": {
      const out = outPath(a[0], ".csv");
      const { columns, matrix } = toMatrix(a[1] as Rows);
      fs.writeFileSync(out, "\ufeff" + XLSX.utils.sheet_to_csv(sheetOf(columns, matrix)), "utf-8");
      return wrote(out);
    }
    case "readText": {
      const p = workPath(String(a[0] ?? ""));
      if (fs.statSync(p).size > 5_000_000) throw new Error("readText: file larger than 5 MB");
      return fs.readFileSync(p, "utf-8");
    }
    case "writeText": {
      const out = outPath(a[0], ".txt");
      if (!TEXT_EXT.has(path.extname(out).toLowerCase())) throw new Error(`writeText: use one of ${[...TEXT_EXT].join(" ")}`);
      fs.writeFileSync(out, String(a[1] ?? ""), "utf-8");
      return wrote(out);
    }
    case "readDocument": {
      const r = await read_document({ path: String(a[0] ?? ""), max_chars: 5_000_000 });
      if (r.text.startsWith("ERROR")) throw new Error(r.text.replace(/^ERROR:\s*/, ""));
      return r.text;
    }
    case "writeWord": {
      const out = await writeDocx(path.basename(String(a[0] || "rapport.docx")), titleFor(String(a[1] ?? ""), String(a[2] ?? "")), String(a[2] ?? ""));
      return wrote(out);
    }
    case "listFiles":
      return listFiles(String(a[0] ?? ""));
    case "acronyms":
      return acronyms();
    case "show": {
      const data = a[0] as Rows | { columns?: string[]; rows?: Rows };
      const rows = Array.isArray(data) ? data : (data?.rows ?? []);
      const { columns, matrix } = toMatrix(rows, Array.isArray(data) ? undefined : data?.columns);
      const objs = matrix.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? null])));
      const name = String(a[1] || "résultat.xlsx");
      st.studio = studioSheet(name.endsWith(".xlsx") ? name : `${name}.xlsx`, "Sheet1", columns, objs);
      return `shown: ${objs.length} rows`;
    }
    default:
      throw new Error(`unknown helper ${op}`);
  }
}

/** Keep the lines that point at the model's code. */
function cleanStack(e: string): string {
  return e
    .split("\n")
    .filter((l) => !/node:|worker_threads|\[worker eval\]|evalmachine|__finish/.test(l))
    .slice(0, 4)
    .join("\n");
}

const OPS = ["readExcel", "readCsv", "writeExcel", "writeCsv", "readText", "writeText", "readDocument", "writeWord", "listFiles", "acronyms", "show"];

/** Files of the user that code may not write over (set for each request). */
let keep = new Set<string>();
export const keepFiles = (files: string[]) => (keep = new Set(files.map((p) => path.resolve(p).toLowerCase())));

export const run_code = (a: { code: string; timeout_s?: number }) => runBox(a);
/** More for a script than files: other calls (a web page), and what is written before the code, on its first line. */
interface More { prelude: string; ops: string[]; call: (op: string, args: unknown[]) => Promise<unknown>; longest: number; signal?: AbortSignal }
export async function runBox({ code, timeout_s = 60 }: { code: string; timeout_s?: number }, more?: More): Promise<ToolOutput> {
  let src = String(code ?? "").replace(/^```(?:js|javascript)?\s*\n?|```\s*$/g, "").trim();
  // Habits of Python that small models keep: comments with #, read_excel for readExcel.
  const parses = (t: string) => {
    try {
      new vm.Script(`(async () => {${t}\n})`);
      return true;
    } catch {
      return false;
    }
  };
  const plain = src.replace(/^([ \t]*)#(?=[\s!])/gm, "$1//");
  if (plain !== src && !parses(src) && parses(plain)) src = plain;
  for (const op of OPS) {
    const snake = op.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
    if (snake !== op && !new RegExp(`(function|const|let|var)\\s+${snake}\\b`).test(src)) src = src.replace(new RegExp(`(?<![\\w.])${snake}(?=\\s*\\()`, "g"), op);
  }
  if (!src) return { text: "ERROR: no code given." };
  if (/\brequire\s*\(/.test(src)) return { text: "ERROR: no require / fs here, and no other program (Python, pip, a shell) can be started: do not try again another way. The pages of a PDF are turned, joined or taken out with pdf_tools. Use the helpers: " + OPS.join(", ") + ' (with await). For a Word file with a map or image, use write_report with ![caption](resultats/file.svg).' };
  if (/^\s*(from\s+[\w.]+\s+import\s|import\s+\w+(\s+as\s+\w+)?\s*$|def\s+\w+\(.*\):)/m.test(src))
    return { text: "ERROR: this is Python, which cannot run here, also not from JavaScript: do not try again. The pages of a PDF are turned, joined or taken out with pdf_tools. run_code runs JavaScript only, with the helpers of its description (await writeWord(path, title, markdown), await writeExcel(path, rows)...). For a Word file with a map or image, write_report does it directly." };
  const limit = Math.min(Math.max(Number(timeout_s) || 60, 5), more?.longest ?? 300) * 1000;
  const st: RunState = { written: [] };
  const maxLog = upTo(12_000, 190_000), maxValue = upTo(6000, 190_000);
  let logs = "";
  const addLog = (t: string) => {
    if (logs.length < maxLog) logs += (logs ? "\n" : "") + t;
  };

  const outcome = await new Promise<{ value?: unknown; error?: string }>((resolve) => {
    const worker = new Worker(WORKER_SRC, { eval: true, workerData: { code: (more?.prelude ?? "") + src, ops: [...OPS, ...(more?.ops ?? [])] }, env: {}, resourceLimits: { maxOldGenerationSizeMb: 1024 }, stdout: true, stderr: true });
    let finished = false;
    const finish = (r: { value?: unknown; error?: string }) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      more?.signal?.removeEventListener("abort", onAbort);
      void worker.terminate();
      resolve(r);
    };
    const timer = setTimeout(() => finish({ error: `timed out after ${limit / 1000} s (infinite loop or too much work?)` }), limit);
    const onAbort = () => finish({ error: "stopped by the user" });
    more?.signal?.addEventListener("abort", onAbort, { once: true });
    worker.on("message", async (m: { type: string; text?: string; id?: number; op?: string; args?: unknown[]; json?: string }) => {
      if (m.type === "log") addLog(String(m.text));
      else if (m.type === "done") {
        try {
          const r = JSON.parse(String(m.json)) as { ok: boolean; u?: boolean; v?: unknown; e?: string };
          finish(r.ok ? { value: r.u ? undefined : r.v } : { error: cleanStack(String(r.e)) });
        } catch {
          finish({ error: "the code returned an unreadable result" });
        }
      }
      else if (m.type === "call") {
        try {
          const value = more?.ops.includes(String(m.op)) ? await more.call(String(m.op), m.args ?? []) : await helper(String(m.op), m.args ?? [], st);
          if (!finished) worker.postMessage({ id: m.id, json: value === undefined ? undefined : JSON.stringify(value) });
        } catch (err) {
          if (!finished) worker.postMessage({ id: m.id, error: `${more?.ops.includes(String(m.op)) ? "page" : m.op}: ${err instanceof Error ? err.message : String(err)}` });
        }
      }
    });
    worker.on("error", (err) => finish({ error: err instanceof Error ? err.message : String(err) }));
    worker.on("exit", (c) => finish({ error: c ? `the code stopped (exit ${c}; out of memory?)` : "the code stopped before finishing" }));
  });

  const parts: string[] = [];
  if (outcome.error) {
    let hint = "";
    if (/undefined|not iterable|is not a function|\.then/i.test(outcome.error)) hint = "\nHint: the helpers are async, write `await readExcel(...)`.";
    if (/is not defined/.test(outcome.error)) hint = "\nHint: only these helpers exist (no require, fs or fetch): " + OPS.join(", ") + ".";
    parts.push(`ERROR: ${outcome.error}${hint}`);
  } else parts.push(whole() && !logs && outcome.value === undefined && !st.written.length && !st.studio ? "The code ran without an error, but it printed nothing, returned nothing and wrote no file: nothing is known or done yet. Print (console.log) or return what you need, or write the file." : "OK: the code ran.");
  if (logs) parts.push(`--- printed output ---\n${logs}${logs.length >= maxLog ? "\n... [output cut]" : ""}`);
  if (!outcome.error && outcome.value !== undefined) {
    const v = typeof outcome.value === "string" ? outcome.value : JSON.stringify(outcome.value, null, 1);
    parts.push(`--- returned value ---\n${v.length > maxValue ? v.slice(0, maxValue) + " ... [cut]" : v}`);
  }
  if (st.written.length) parts.push(`--- files written (download links are shown to the user) ---\n${st.written.map(rel).join("\n")}`);

  // Open the result beside the chat: the table passed to show(), else the last Excel file written.
  let studio = st.studio;
  const lastXlsx = [...st.written].reverse().find((p) => /\.(xlsx|csv)$/i.test(p));
  if (!studio && lastXlsx) {
    try {
      studio = studioBook(rel(lastXlsx), path.basename(lastXlsx).replace(/\.csv$/i, ".xlsx"));
    } catch {
      /* preview only */
    }
  }
  return { text: parts.join("\n\n"), links: st.written, studio };
}
