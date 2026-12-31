/**
 * Tables inside Word and PDF files, so every Excel tool can use them as data.
 * A .docx or .pdf given to a table tool is converted once to an Excel file in resultats/.tables/
 * (cached while the source file does not change).
 */
import fs from "fs";
import path from "path";
import { CLI, OUT, STATE, TABLES_DIR, rel, safeName, workPath } from "./config.ts";
import { wordText } from "./docxText.ts";
import { createHash } from "node:crypto";
import { doclingPages, readFor, reads } from "./docling.ts";
import { pdfBlocks } from "./pdfText.ts";
import { type Block, asGrid, isLabel, tableReader } from "./tableShape.ts";
import type { Twice } from "./columns.ts";
import { Cell, normValue, saveExcel, studioSheets } from "./files.ts";

export type Grid = string[][];

/** Tables of a Word file, merged cells repeated so columns stay aligned. */
export async function docxTables(p: string): Promise<Grid[]> {
  const grids = await wordText(p).then((w) => gridsOf(w.blocks, w.above));
  return joinCut(grids);
}

/** The second part of a table cut by a page has the names of the first. */
/** "Budget (MDH)" above "Prévu" and "Engagé": each column keeps the name of its group, and its unit. */
function withGroups(b: Extract<Block, { rows: string[][] }>, g: Grid): Grid {
  const heads = [...(b.heads ?? [])].sort((x, y) => x - y), last = heads.at(-1);
  if (last === undefined || heads.length < 2 || !g.length || g[0].length !== b.rows[0].length || g[0].some((x, c) => x !== (b.rows[last][c] ?? "").trim())) return g;
  const names = g[0].map((name, c) => {
    const up = heads.slice(0, -1).filter((r) => { const j = b.joined?.get(r); return (j?.has(c) || j?.has(c + 1)) && (j?.size ?? 0) < g[0].length - 1; }).map((r) => (b.rows[r][c] ?? "").trim()).filter((x) => x && x !== name);
    return [...new Set(up), name].join(" - ");
  });
  return [names, ...g.slice(1)];
}
const places = new WeakMap<Grid, { page?: number; title?: string }>();
/** Where a table was, and the line that names it. */
export const placeOf = (g: Grid) => places.get(g);
const NAMES = /^\s*(tables?|tableaux?|tab\.|(ال)?جدول)/i;
const gridsOf = (all: Block[], above?: string[][]) => {
  // The data of the charts only when the file has no table of its own.
  const blocks = all.some((b) => "rows" in b && !b.figure) ? all.filter((b) => !("rows" in b && b.figure)) : all;
  const reader = tableReader(above);
  let title = "";
  return blocks.flatMap((b) => {
    if (!("rows" in b)) {
      title = b.kind === "caption" || b.kind === "heading" || b.kind === "title" || (b.text.length < 140 && NAMES.test(b.text)) ? b.text : "";
      return reader.text(), [];
    }
    const g = withGroups(b, asGrid(b, reader.table(b)));
    places.set(g, { page: Number(/^page (\d+)/.exec(b.at ?? "")?.[1]) || undefined, title });
    title = "";
    return [g];
  });
};
const sameNames = (a: string[], b: string[]) => a.length === b.length && a.map(plainName).join("|") === b.map(plainName).join("|");
/** The same name can be read with other spaces on the next page. */
const plainName = (s: string) => s.normalize("NFKC").replace(/[\s\u0640\u200e\u200f]+/g, "").toLowerCase();
/** One form per person: all of them in one table. A list cut by a page: put together again. */
const joinCut = (grids: Grid[]) => grids.reduce<Grid[]>((out, g) => {
  const last = out[out.length - 1];
  if (last && last[0].length > 1 && sameNames(last[0], g[0]) && last[0].some(isLabel)) last.push(...g.slice(1));
  else {
    const c = [...g];
    places.set(c, places.get(g) ?? {});
    out.push(c);
  }
  return out;
}, []);

/** Tables of a PDF (ruled tables first, then text aligned in columns). */
export async function pdfTables(p: string): Promise<Grid[]> {
  if (doclingPages(p).size) {
    const exact = joinCut(gridsOf((await pdfBlocks(p)).blocks));
    if (exact.length) return exact;
  }
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: fs.readFileSync(p) });
  try {
    let tables: Grid[] = [];
    try {
      const r = await parser.getTable();
      tables = (r.mergedTables?.length ? r.mergedTables : r.pages.flatMap((pg) => pg.tables)).map((t) => t.map((row) => row.map((c) => String(c ?? "").replace(/\s+/g, " ").trim())));
    } catch {
      /* no ruled tables */
    }
    tables = tables.filter((t) => t.length >= 2 && Math.max(...t.map((r) => r.length)) >= 2);
    if (tables.length) return tables;
    // Not ruled: by the place of the words.
    tables = gridsOf((await pdfBlocks(p)).blocks);
    if (tables.length) return joinCut(tables);
    // Fallback 1: text items separated by a horizontal gap (tabs), with a normal then a small gap.
    for (const cellThreshold of [7, 2]) {
      const text = (await parser.getText({ cellSeparator: "\t", cellThreshold })).text;
      tables = splitBlocks(text.split(/\r?\n/).map((line) => line.trim().split(/\t+|\s{2,}/).map((c) => c.trim()).filter(Boolean)));
      if (tables.length) return tables;
    }
    // Fallback 2: lines that end with the same number of numbers (statistics tables).
    const lines = (await parser.getText()).text.split(/\r?\n/).map((l) => l.trim());
    return numericTailTables(lines);
  } finally {
    await parser.destroy();
  }
}

/** Consecutive rows with about the same number of cells (3+ rows, 2+ cells). */
function splitBlocks(rows: string[][]): Grid[] {
  const tables: Grid[] = [];
  let block: Grid = [];
  const flush = () => {
    if (block.length >= 3) tables.push(block);
    block = [];
  };
  for (const cells of rows) {
    if (cells.length >= 2 && (!block.length || Math.abs(cells.length - block[0].length) <= 1)) block.push(cells);
    else {
      flush();
      if (cells.length >= 2) block.push(cells);
    }
  }
  flush();
  return tables;
}

const NUM_TOKEN = /^[-+]?\d[\d\s.,]*%?$/;

function numericTailTables(lines: string[]): Grid[] {
  const tail = (l: string) => {
    const toks = l.split(/\s+/).filter(Boolean);
    let k = 0;
    while (k < toks.length - 1 && NUM_TOKEN.test(toks[toks.length - 1 - k])) k++;
    return { toks, k };
  };
  const tables: Grid[] = [];
  let i = 0;
  while (i < lines.length) {
    const { k } = tail(lines[i]);
    if (!k) { i++; continue; }
    let j = i;
    while (j < lines.length && tail(lines[j]).k === k) j++;
    if (j - i >= 2) {
      const rows = lines.slice(i, j).map((l) => {
        const { toks } = tail(l);
        return [toks.slice(0, toks.length - k).join(" "), ...toks.slice(toks.length - k)];
      });
      // Header: the line just above, its last k words as the number columns.
      const h = i > 0 ? lines[i - 1].split(/\s+/).filter(Boolean) : [];
      const header = h.length > k ? [h.slice(0, h.length - k).join(" "), ...h.slice(h.length - k)] : ["col_1", ...Array.from({ length: k }, (_, n) => `col_${n + 2}`)];
      tables.push([header, ...rows]);
    }
    i = Math.max(j, i + 1);
  }
  return tables;
}

export async function tablesOf(file: string): Promise<Grid[]> {
  const p = workPath(file);
  if (!fs.existsSync(p)) throw new Error(`file not found: ${file}. Use list_files.`);
  const ext = path.extname(p).toLowerCase();
  if (ext === ".docx") return docxTables(p);
  // A scan: its tables as the user left them on the board.
  if (ext === ".pdf") return (await (await import("./scanBoard.ts")).boardTables(p)) ?? pdfTables(p);
  throw new Error(`${ext} is not a Word or PDF file`);
}

/** How a table writes its numbers: "1.245,50" (dots) or "1,245.50" (commas); "" when nothing in it shows it. */
function writes(g: Grid): "dots" | "commas" | "" {
  const v = g.slice(1).flat().map((x) => x.trim().replace(/\s*%$/, "")).filter((x) => /^-?\d[\d.,]*$/.test(x));
  const dots = v.some((x) => /^-?\d+,\d{1,2}$|^-?\d{1,3}(\.\d{3})+,\d+$|^-?\d{1,3}(\.\d{3}){2,}$/.test(x)), commas = v.some((x) => /^-?\d+\.\d{1,2}$|^-?0\.\d+$|^-?\d{1,3}(,\d{3})+\.\d+$|^-?\d{1,3}(,\d{3}){2,}$/.test(x));
  return dots === commas ? "" : dots ? "dots" : "commas";
}
/** "3.450.000,00" as a number; null: "1.245" could be 1245 or 1,245, it stays as it is written; undefined: not written in groups. */
function grouped(v: string, style: "dots" | "commas" | ""): number | null | undefined {
  if (/^-?[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(v)) {
    if (style === "dots" || /,|\..*\./.test(v)) return Number(v.replace(/\./g, "").replace(",", "."));
    return style === "commas" ? undefined : null;
  }
  if (/^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(v) && (style === "commas" || /\.|,.*,/.test(v))) return Number(v.replace(/,/g, ""));
  return undefined;
}

/** Grid -> columns + rows (first row = header; pads short rows). */
export function gridToFrame(g: Grid): { columns: string[]; rows: Record<string, Cell>[] } {
  const width = Math.max(...g.map((r) => r.length));
  const seen: Record<string, number> = {};
  const columns = Array.from({ length: width }, (_, i) => {
    const c = (g[0][i] ?? "").trim() || `col_${i + 1}`;
    seen[c] = (seen[c] ?? 0) + 1;
    return seen[c] > 1 ? `${c}_${seen[c]}` : c;
  });
  const style = writes(g);
  const rows = g.slice(1).map((r) => {
    const o: Record<string, Cell> = {};
    columns.forEach((c, i) => {
      const v = (r[i] ?? "").trim();
      const big = grouped(v, style);
      if (big !== undefined) return void (o[c] = big ?? v);
      const n = !/^0\d/.test(v) && /^-?[\d\s]+([.,]\d+)?$/.test(v) && v.replace(/\s/g, "").length < 16 ? Number(v.replace(/\s/g, "").replace(",", ".")) : NaN;
      o[c] = v === "" ? null : Number.isFinite(n) ? n : v;
    });
    return o;
  });
  return { columns, rows };
}

/**
 * A Word / PDF file given where a table is expected: returns the path of an Excel copy of its table
 * (`table` = 1-based index; 0 = the largest table). Other files are returned unchanged.
 */
export async function asTable(file: string, table = 0): Promise<string> {
  if (!file || !/\.(docx|pdf)$/i.test(file)) return file;
  const p = workPath(file);
  if (!fs.existsSync(p)) return file;
  const dir = TABLES_DIR;
  // "v3": the copies made by older versions could hold mixed columns.
  const cached = path.join(dir, `${safeName(path.parse(p).name)}${/\.pdf$/i.test(p) && doclingPages(p).size ? `_d${doclingPages(p).size}${[...doclingPages(p).values()].some((g) => g.by) ? "p" : ""}${reads() ? `_${createHash("sha256").update(reads()).digest("hex").slice(0, 8)}` : ""}` : ""}_v3_t${table}.xlsx`);
  const changed = /\.pdf$/i.test(p) && (await (await import("./scanBoard.ts")).boardTables(p));
  if (!changed && !fs.existsSync(`${cached}.board`) && fs.existsSync(cached) && fs.statSync(cached).mtimeMs >= fs.statSync(p).mtimeMs) return rel(cached);
  // A copy made from a corrected board is of this conversation only: the next one makes its own.
  if (changed) fs.mkdirSync(dir, { recursive: true }), fs.writeFileSync(`${cached}.board`, ""); else fs.rmSync(`${cached}.board`, { force: true });
  const tables = await tablesOf(file);
  if (!tables.length) throw new Error(`no table found in ${file}. Use read_document to read its text.`);
  const pick = table > 0 ? tables[table - 1] : [...tables].sort((a, b) => b.length - a.length)[0];
  if (!pick) throw new Error(`${file} has ${tables.length} tables (table must be 1..${tables.length})`);
  const f = gridToFrame(pick);
  saveExcel(cached, f.columns, f.rows);
  return rel(cached);
}

/** In Excel "87 %" is a number too, and the big numbers and the cents are shown as they were written. */
function asNumbers(ws: any, utils: any, t: Grid) {
  for (const at of Object.keys(ws)) {
    if (at[0] === "!") continue;
    const { r, c } = utils.decode_cell(at), x = ws[at], s = String(t[r]?.[c] ?? "").trim();
    if (!r) continue;
    const pct = /^(-?\d{1,3}(?:[.,]\d+)?)\s*%$/.exec(s), cut = /[.,](\d{1,2})\s*%?$/.exec(s)?.[1].length ?? 0;
    if (x.t === "s" && pct) Object.assign(x, { t: "n", v: Number((Number(pct[1].replace(",", ".")) / 100).toFixed(cut + 4)), z: cut ? `0.${"0".repeat(cut)}%` : "0%" });
    else if (x.t === "n" && /^-?\d{1,3}([.,\s]\d{3})+(?!\d)/.test(s) && Math.abs(x.v) >= 1000) x.z = `#,##0${cut ? `.${"0".repeat(cut)}` : ""}`;
    else if (x.t === "n" && cut) x.z = `0.${"0".repeat(cut)}`;
    else continue;
    delete x.w;
  }
}

/** The figures of a scan that two readers read differently are said, never hidden. */
async function toCheck(file: string): Promise<string> {
  if (!/\.pdf$/i.test(file)) return "";
  const d = (await import("./scanBoard.ts")).doubts(workPath(file));
  return d.length ? `\nTell the user:\n- ${d.length} figure(s) of this scan are not sure, compare them with the paper: ${d.slice(0, 15).map((x) => `p. ${x.page}, ${x.row}: ${x.now} (or ${x.other})`).join("; ")}` : "";
}

/** The Excel files made from the tables of a document: from which one, for which conversation, and when they were written last. */
interface Made { reads: string; board: string; source: string; at: number }
const LIST = path.join(STATE, "extracted.json");
const made = (): Record<string, Made> => {
  try { return Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(LIST, "utf-8"))).map(([k, v]) => [k, typeof v === "string" ? { reads: v, board: "", source: "", at: 0 } : (v as Made)])); } catch { return {}; }
};
const setMade = (file: string, m: Made) => {
  const { [file]: _, ...by } = made();
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(LIST, JSON.stringify(Object.fromEntries([...Object.entries(by).slice(-2000), [file, m]])));
};
/** A table taken from a document, or a copy of one: its words are the ones of the paper, only the user changes them. */
export const fromPaper = (p: string): boolean => Boolean(made()[rel(p)]?.source);
export const copyOfPaper = (from: string, to: string) => { const m = made()[rel(from)]; if (m?.source && rel(from) !== rel(to)) setMade(rel(to), { ...m, board: "", at: 0 }); };
export const NOT_YOURS = "ERROR: nothing was changed. The words and figures of a table taken from a document are never corrected or replaced by you, not with another tool or a script either: only the user decides. Tell the user the words that look wrong and what you would write, and that they can change them with a click on the yellow cells of the table, or by writing here which word becomes which.";
/** Did the user write this value? */
export const userWrote = (asked: string, v: unknown): boolean => {
  const s = normValue(v), t = normValue(asked), edge = (c: string | undefined) => !c || !/[\p{L}\p{N}]/u.test(c);
  for (let i = s ? t.indexOf(s) : -1; i >= 0; i = t.indexOf(s, i + 1)) if (edge(t[i - 1]) && edge(t[i + s.length])) return true;
  return false;
};
/** A script that replaces words in such a table. */
export const swapsWords = (code: string, asked: string): boolean =>
  Object.entries(made()).some(([f, m]) => m.source && code.includes(path.basename(f))) &&
  ([...code.matchAll(/replace\w*\(\s*r?(["'`])(?:(?!\1).)*\1\s*,\s*(["'`])((?:(?!\2).)*)\2/g)].some((x) => /[\p{L}\p{N}]/u.test(x[3]) && !userWrote(asked, x[3])) ||
    [...code.matchAll(/(["'`])((?:(?!\1).)*\p{Script=Arabic}(?:(?!\1).)*)\1\s*:\s*(["'`])((?:(?!\3).)*)\3/gu)].some((x) => /replace/.test(code) && !userWrote(asked, x[4])));
/** The tables taken from documents stay as they are while a script runs. */
export function guardPaper(): () => boolean {
  const list = Object.entries(made()).filter(([f, m]) => m.source && fs.existsSync(workPath(f))).slice(-40).map(([f]) => ({ p: workPath(f), was: fs.readFileSync(workPath(f)), at: fs.statSync(workPath(f)).mtimeMs / 1000 }));
  return () => list.filter(({ p, was, at }) => { if (fs.existsSync(p) && fs.readFileSync(p).equals(was)) return false; fs.writeFileSync(p, was); fs.utimesSync(p, at, at); return true; }).length > 0;
}
/** The file another conversation made is not written over: this one gets "NAME 2". */
function ownFile(file: string): string {
  const by = made(), { dir, name, ext } = path.parse(file);
  let out = file;
  for (let i = 2; fs.existsSync(out) && reads() && by[rel(out)] && by[rel(out)].reads !== reads(); i++) out = path.join(dir, `${name} ${i}${ext}`);
  return out;
}

const MOST_SHOWN = 3000;
/** The tables of a document in one Excel file, a sheet each, with the words to check. */
async function writeTables(out: string, tables: Grid[], keep: string[][], twice: Twice[][]) {
  const XLSX = await import("xlsx"), { suspects } = await import("./spelling.ts"), { columnSuspects } = await import("./columns.ts"), wb = XLSX.utils.book_new();
  // Words that look wrong, and in a scan the cells that do not fit their column, are shown to the user, never changed by themselves.
  const doubt = tables.map((t, i) => [...(twice[i] ? columnSuspects(t, keep[i] ?? [], twice[i]) : []), ...suspects(t, keep[i] ?? [])]), lines: string[] = [];
  tables.forEach((t, i) => {
    const f = gridToFrame(t), ws = XLSX.utils.aoa_to_sheet([f.columns, ...f.rows.map((r) => f.columns.map((c) => r[c] ?? null))]);
    asNumbers(ws, XLSX.utils, t);
    XLSX.utils.book_append_sheet(wb, ws, `Tableau ${i + 1}`);
    lines.push(`Tableau ${i + 1}: ${f.rows.length} rows × ${f.columns.length} columns — ${f.columns.slice(0, 8).join(" | ")}`);
  });
  // Written beside first: a file that is open in Excel says so, and stays whole.
  const part = `${out}.new.xlsx`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    fs.writeFileSync(part, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
    await (await import("./excelLook.ts")).dressExcel(part, doubt);
    fs.renameSync(part, out);
  } finally {
    fs.rmSync(part, { force: true });
  }
  return { doubt, lines };
}
const keptIn = async (source: string): Promise<string[][]> => (/\.pdf$/i.test(source) ? (await import("./scanBoard.ts")).keptWords(workPath(source)) : []);
/** For each table of a scan, the figures read in two ways; nothing for another document. */
const twiceOf = async (source: string): Promise<Twice[][]> => {
  if (!/\.pdf$/i.test(source)) return [];
  const { isRead, twiceIn, boardTables } = await import("./scanBoard.ts"), p = workPath(source);
  if (!isRead(p)) return [];
  const all = await twiceIn(p), now = await boardTables(p);
  // A table was taken off the board: the figures are looked for in all that are left.
  return now && now.length !== all.length ? now.map(() => all.flat()) : all;
};
/** For the Excel panel: one tab for each table. `file`: what is changed there is saved in that file. */
function tabs(out: string, tables: Grid[], keep: string[][], twice: Twice[][]) {
  const sheets = studioSheets(tables.map((t, i) => ({ name: `Tableau ${i + 1}`, ...gridToFrame(t) })), MOST_SHOWN).map((s, i) => ({ ...s, keep: keep[i] ?? [], ...(twice[i] ? { twice: twice[i].map(({ row, now, other }) => ({ row, now, other })) } : {}) }));
  return { ...sheets[0], ...(sheets.length > 1 ? { sheets, at: 0 } : {}), ...(tables.every((t) => t.length <= MOST_SHOWN) ? { file: rel(out) } : {}) };
}
type Sheet = { columns: unknown[]; rows: unknown[][]; keep?: string[] };
const inside = async <T>(m: Made, work: () => Promise<T>): Promise<T> => {
  const { hereNow } = await import("./board.ts");
  return readFor.run(m.reads, () => hereNow.run({ id: m.board, name: "", asked: "" }, work));
};
const written = async (file: string, m: Made, tables: Grid[], keep: string[][]) => {
  const p = workPath(file);
  // Changed in Excel since: that work is not lost.
  if (fs.existsSync(p) && m.at && Math.abs(fs.statSync(p).mtimeMs - m.at) > 2) throw new Error(`${path.basename(file)} was changed outside Nabih: it is not written over`);
  await writeTables(p, tables, keep, await twiceOf(m.source)).catch((e) => { throw /EBUSY|EPERM|EACCES/.test(String(e?.code)) ? new Error(`${path.basename(file)} is open in Excel: close it there, then change the word again`) : e; });
  setMade(file, { ...m, at: fs.statSync(p).mtimeMs });
};
/** What the user changed in the Excel panel goes into the file, and on the cards of the board. */
export async function saveTables(file: string, sheets: Sheet[]): Promise<{ board: string }> {
  const m = made()[file];
  if (!m?.source) throw new Error("this table is not one that Nabih took from a document");
  return inside(m, async () => {
    const base = await tablesOf(m.source);
    if (base.length !== sheets.length) throw new Error("the tables of the board are no longer the same: extract them again");
    const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
    const now = sheets.map((s, i) => {
      const g = base[i], f = gridToFrame(g), same = s.columns.length === f.columns.length && s.rows.length === f.rows.length;
      if (!same) return [s.columns.map(text), ...s.rows.map((r) => s.columns.map((_, c) => text(r[c])))];
      // What was not touched stays as it was written: "87 %", "1.250.000,50".
      return [f.columns.map((c, k) => (text(s.columns[k]) === c ? g[0][k] ?? "" : text(s.columns[k]))), ...f.rows.map((r, y) => f.columns.map((c, k) => (text(s.rows[y][k]) === text(r[c]) ? g[y + 1][k] ?? "" : text(s.rows[y][k]))))];
    });
    const keep = sheets.map((s) => (Array.isArray(s.keep) ? s.keep.map(String).slice(0, 2000) : []));
    await written(file, m, now, keep);
    const board = /\.pdf$/i.test(m.source) && m.board && (await (await import("./scanBoard.ts")).keepTables(workPath(m.source), m.board, now.map((rows, i) => ({ rows, keep: keep[i] }))));
    return { board: board ? m.board : "" };
  });
}
/** What the user changed on the board goes into the Excel files made from its tables. */
export async function tablesOfBoard(board: string): Promise<Array<{ file: string; spreadsheet?: Record<string, unknown>; error?: string }>> {
  const out: Array<{ file: string; spreadsheet?: Record<string, unknown>; error?: string }> = [];
  for (const [file, m] of Object.entries(made())) {
    if (!board || m.board !== board || !/\.pdf$/i.test(m.source) || !fs.existsSync(workPath(file)) || !fs.existsSync(workPath(m.source))) continue;
    try {
      out.push(await inside(m, async () => {
        const tables = await tablesOf(m.source), keep = await keptIn(m.source);
        if (!tables.length) throw new Error("no table is left on the board");
        await written(file, m, tables, keep);
        return { file, spreadsheet: tabs(workPath(file), tables, keep, await twiceOf(m.source)) };
      }));
    } catch (e) { out.push({ file, error: e instanceof Error ? e.message : String(e) }); }
  }
  return out;
}

/** extract_tables tool: every table of a Word/PDF file saved to one Excel file (one sheet each). */
export async function extract_tables(args: { path: string; output?: string; to?: string }) {
  if (!args.path) return { text: 'ERROR: path is missing: the PDF or Word file that has the tables.' };
  const tables = await tablesOf(String(args.path));
  if (!tables.length) return { text: `No table found in ${args.path}. Use read_document to read its text.` };
  if (/docx?|word/i.test(`${args.to ?? ""} ${path.extname(args.output ?? "")}`)) {
    const { tablesToWord } = await import("./pdfWord.ts");
    const stem = path.parse(String(args.path)).name;
    fs.mkdirSync(OUT, { recursive: true });
    let out = path.join(OUT, `${safeName(args.output ? path.parse(args.output).name : `${stem}_tableaux`)}.docx`);
    // The file the tables come from is never written over.
    if (path.resolve(out) === path.resolve(workPath(String(args.path)))) out = path.join(OUT, `${safeName(`${stem}_tableaux`)}.docx`);
    fs.writeFileSync(out, await tablesToWord(tables, stem.replace(/_/g, " ")));
    return { text: `Extracted ${tables.length} table(s) from ${args.path} to ${rel(out)}, from all the pages, ${tables.reduce((n, t) => n + t.length - 1, 0)} rows in all (a table that goes on over several pages is one table):\n${tables.map((t, i) => `Table ${i + 1}: ${t.length - 1} rows × ${t[0].length} columns — ${t[0].slice(0, 8).join(" | ")}`).slice(0, 60).join("\n")}`, links: [out] };
  }
  const keep = await keptIn(String(args.path)), twice = await twiceOf(String(args.path));
  const name = safeName(args.output ? (/\.xlsx$/i.test(args.output) ? args.output : `${args.output}.xlsx`) : `${path.parse(String(args.path)).name}_tableaux.xlsx`);
  const out = ownFile(path.join(OUT, name)), { doubt, lines } = await writeTables(out, tables, keep, twice);
  setMade(rel(out), { reads: reads(), board: (await import("./board.ts")).hereNow.getStore()?.id ?? "", source: rel(workPath(String(args.path))), at: fs.statSync(out).mtimeMs });
  const odd = [...new Map(doubt.flat().filter((d) => !d.why).map((d) => [d.word, d])).values()];
  const say = odd.length ? `\nTell the user (nothing was corrected, they decide): ${odd.length} word(s) may be misspelled, in yellow in the Excel file with a suggestion, listed in its last sheet; ${!CLI && /\.(pdf|png|jpe?g|webp|bmp|tiff?)$/i.test(String(args.path)) ? "on the board, a click on a yellow word corrects it or keeps it, then ask for the Excel file again" : "they can say which ones to correct"}: ${odd.slice(0, 12).map((d) => `${d.word} → ${d.to[0]}`).join("; ")}` : "";
  // The figures read in two ways are said by toCheck.
  const off = doubt.flatMap((l, i) => l.filter((d) => d.why && d.why[0] !== "Read in two ways").map((d) => `${tables.length > 1 ? `table ${i + 1}, ` : ""}row ${d.cells[0][0]}, ${tables[i][0][d.cells[0][1]]}: ${d.word} (${d.why![0]}${d.to.length ? `; perhaps ${d.to.join(" or ")}` : ""})`));
  const odd2 = off.length ? `\nTell the user (nothing was changed, they decide): ${off.length} cell(s) do not fit their column, in yellow with the reason, to compare with the paper: ${off.slice(0, 12).join("; ")}${off.length > 12 ? `; and ${off.length - 12} more` : ""}` : "";
  return {
    text: `Extracted ${tables.length} table(s) from ${args.path} to ${rel(out)} (one sheet per table):\n${lines.join("\n")}${await toCheck(String(args.path))}${odd2}${say}`,
    links: [out],
    sheet: tabs(out, tables, keep, twice),
  };
}
