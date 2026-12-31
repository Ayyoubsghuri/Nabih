/**
 * Search inside the user's files before reading them: Word (paragraphs, lines of tables), Excel, PDF, PowerPoint, text.
 * A line of a table comes back with the names of its columns ("Nom = …; CIN = …").
 */
import fs from "fs";
import path from "path";
import * as XLSX from "xlsx";
import { CLI, WORK, rel, workPath } from "./config.ts";
import { given, upTo } from "./room.ts";
import { wordText } from "./docxText.ts";
import { ToolOutput, normValue, oldWord, read_document, trimSheets } from "./files.ts";
import { doclingPages, reads } from "./docling.ts";
import { pdfBlocks } from "./pdfText.ts";
import { type Piece, byMeaning, meaningReady, nearLines, tidyMeaning } from "./meaning.ts";
import { readApart } from "./reader.ts";
import { type Unit as Shown, noteOf, readTable, recText, unitsOf } from "./tableShape.ts";

type Unit = Shown & { key?: string };
interface Opened { units: Unit[]; about: string[]; size: number }

/** Digits of Arabic keyboards, spelling variants, spaces and dashes do not count. */
export const flat = (s: string) => normValue(s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))).replace(/[\s\-_/.'’]/g, "");
const plainWords = (s: string) => normValue(s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 || /\d/.test(w));

async function open(p: string): Promise<Opened> {
  const ext = path.extname(p).toLowerCase();
  const units: Unit[] = [];
  const about: string[] = [];
  if (/^\.(xlsx?|xlsm|ods|csv|tsv)$/.test(ext)) {
    const text = ext === ".csv" || ext === ".tsv";
    const wb = trimSheets(text ? XLSX.read(fs.readFileSync(p, "utf-8").replace(/^\uFEFF/, ""), { type: "string", raw: true, FS: ext === ".tsv" ? "\t" : undefined }) : XLSX.read(fs.readFileSync(p), { type: "buffer" }));
    for (const n of wb.SheetNames) {
      const ws = wb.Sheets[n];
      const { r: first, c: left } = ws?.["!ref"] ? XLSX.utils.decode_range(ws["!ref"]!).s : { r: 0, c: 0 };
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", raw: false, blankrows: true }).map((r) => r.map((c) => String(c ?? "")));
      // Merged cells hold their value once, in the first of them.
      const joined = new Map<number, Set<number>>();
      for (const m of (ws?.["!merges"] ?? []).slice(0, 20_000)) for (let r = m.s.r - first; r <= Math.min(m.e.r - first, rows.length - 1); r++) for (let c = m.s.c - left; c <= m.e.c - left && c < (rows[r]?.length ?? 0); c++) {
        rows[r][c] = rows[m.s.r - first]?.[m.s.c - left] ?? "";
        if (c > m.s.c - left) joined.set(r, (joined.get(r) ?? new Set()).add(c));
      }
      const t = readTable({ rows, joined }), note = noteOf(t, { rows });
      for (const x of t.top ?? []) units.push({ where: `sheet ${n}, row ${first + x.from + 1}`, text: x.cells.join(" | "), shown: recText(x), row: true, plain: "" });
      for (const x of t.recs) units.push({ where: `sheet ${n}, ${x.from === x.to || t.kind === "turned" ? `row ${first + x.from + 1}` : `rows ${first + x.from + 1}-${first + x.to + 1}`}`, text: `${x.section} ${x.pairs ? x.pairs.map(([k, v]) => (x.card ? `${k} ${v}` : v)).join(" | ") : x.cells.join(" | ")}`, shown: recText(x), row: true, plain: "", note });
      about.push(`sheet "${n}": ${rows.length} rows${t.names ? `, columns: ${t.names.filter(Boolean).slice(0, 40).join(" | ")}` : ""}`);
    }
  } else if (ext === ".docx") {
    const w = await wordText(p);
    const r = unitsOf(w.blocks, w.above);
    units.push(...r.units);
    about.push(`${r.paragraphs} paragraphs, ${r.tables} tables, ${w.images.length} pictures`, ...r.about);
  } else if (ext === ".doc") {
    const r = unitsOf(await oldWord(p));
    units.push(...r.units);
    about.push(`${r.paragraphs} paragraphs, ${r.tables} tables`, ...r.about);
  } else if (ext === ".pdf") {
    const d = await pdfBlocks(p);
    const r = unitsOf(d.blocks);
    units.push(...r.units);
    about.push(`${d.pages} pages${units.length ? "" : ": no text, it is probably a scan"}`, ...r.about);
  } else {
    const raw = ext === ".pptx" ? (await read_document({ path: rel(p), max_chars: 1e9 })).text : fs.readFileSync(p, "utf-8");
    let slide = "";
    raw.split(/\r?\n/).forEach((x, i) => {
      if (ext === ".pptx") slide = /^## (Slide \d+)/.exec(x)?.[1].toLowerCase() ?? slide;
      if (x.trim()) units.push({ where: ext === ".pptx" ? slide : `line ${i + 1}`, text: x.trim(), shown: x.trim(), row: false, plain: "" });
    });
    about.push(ext === ".pptx" ? `${slide.replace(/\D/g, "") || 0} slides` : `${units.length} lines`);
  }
  return { units, about, size: units.reduce((n, u) => n + u.text.length, 0) };
}

// The files just searched stay open: the next question about them is answered at once.
const kept = new Map<string, Opened>();
async function opened(p: string): Promise<Opened> {
  const s = fs.statSync(p);
  const key = `${p}|${s.mtimeMs}|${s.size}|${/\.pdf$/i.test(p) ? `${doclingPages(p).size} ${reads()}` : ""}`;
  let o = kept.get(key);
  kept.delete(key);
  o ??= await open(p);
  kept.set(key, o);
  let total = 0;
  for (const k of [...kept.keys()].reverse()) {
    total += kept.get(k)!.size;
    if (total > 25_000_000 && k !== key) kept.delete(k);
  }
  return o;
}

export const near1 = (a: string, b: string): boolean => {
  // One letter or digit wrong, missing, added, or two swapped.
  if (a === b || Math.abs(a.length - b.length) > 1) return a === b;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
};

const show = (u: Unit, mark = "» ") => `${mark}${u.where}: ${u.shown.replace(/\s+/g, " ").slice(0, upTo(2500, 50_000))}`;

export interface FileHits { total: number; exact: boolean; lines: string[]; close: string[]; searched: number }
/** In one file: the words as written, else all of them on the same line in any order; `close` = nearly the same. */
export async function searchOne(a: { path: string; query: string; max?: number }): Promise<FileHits> {
  const { units } = await opened(a.path);
  const q = flat(a.query), words = [...new Set(plainWords(a.query))], max = a.max ?? 40;
  const key = (u: Unit) => (u.key ??= flat(u.text));
  let hits = q ? units.filter((u) => key(u).includes(q)) : [];
  // Q159421 is not Q1594210.
  if (/\d$/.test(q)) {
    const whole = hits.filter((u) => new RegExp(`(?<![\\p{L}\\d])${q.split("").map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s\\-_/.]*")}(?!\\d)`, "u").test(normValue(u.text)));
    if (whole.length) hits = whole;
  }
  const exact = hits.length > 0;
  if (!exact && words.length > 1) hits = units.filter((u) => words.every((w) => key(u).includes(flat(w))));
  const lines: string[] = [];
  const at = new Map(units.map((u, i) => [u, i]));
  const given = new Set<number>(), notes = new Set<string>();
  for (const u of hits.slice(0, max)) {
    const i = at.get(u)!;
    // A paragraph is understood with those around it; a line of a table is complete.
    if (!u.row && hits.length <= 6) for (let k = Math.max(0, i - 2); k <= Math.min(units.length - 1, i + 2); k++) {
      if (given.has(k) || (units[k].row && k !== i)) continue;
      given.add(k);
      lines.push(hits.includes(units[k]) ? show(units[k]) : show(units[k], "  ").slice(0, upTo(400)));
    } else if (!given.has(i)) {
      given.add(i);
      lines.push(show(u));
      if (u.note && notes.size < 3 && !notes.has(u.note)) notes.add(u.note);
    }
  }
  lines.push(...notes);
  const close: string[] = [];
  if (!hits.length && words.length === 1 && q.length >= 5) for (const u of units) {
    const w = u.text.split(/[\s|]+/).find((x) => near1(flat(x), q));
    if (w && close.push(show(u, "~ ")) >= 5) break;
  }
  return { total: hits.length, exact, lines, close, searched: units.length };
}

/** The lines and paragraphs of a file, each with its place. */
export const fileUnits = (p: string): Promise<{ units: Shown[]; about: string[] }> => opened(p);

/** For the search by meaning: what is read there, line by line. */
export async function piecesOne(a: { path: string }): Promise<Piece[]> {
  return (await opened(a.path)).units.slice(0, 20_000).map((u) => ({ where: u.where, text: (u.row ? u.shown : u.text).slice(0, 1400) }));
}

/** What a file holds, without its text. */
export async function outlineOne(a: { path: string }): Promise<string> {
  const o = await opened(a.path);
  const titles = o.units.filter((u) => !u.row && u.text.length < 90 && /^(#+ |\d+[.)-]|[IVX]+[.)-]|(article|chapitre|partie|annexe|section)\b|(الفصل|المادة|الباب|القسم|أولا|ثانيا|ثالثا|رابعا)|.*:$)/i.test(u.text)).slice(0, upTo(40, 3000)).map((u) => `  ${u.where}: ${u.text}`);
  return [...o.about, `${o.size} characters`, titles.length ? `Titles:\n${titles.join("\n")}` : "", `First lines:\n${o.units.slice(0, upTo(5, 30)).map((u) => show(u, "  ").slice(0, upTo(300, 2000))).join("\n")}`].filter(Boolean).join("\n");
}

const SEARCHED = /\.(docx?|pdf|pptx|txt|md|xlsx|xls|xlsm|ods|csv|tsv|json|html?|xml|log|ini|ya?ml|sql)$/i;
function filesOf(folder: string, max = 3000): string[] {
  const out: string[] = [];
  const go = (d: string) => {
    let list: fs.Dirent[] = [];
    try {
      list = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) if (e.isFile() && SEARCHED.test(e.name) && !e.name.startsWith("~$") && out.length < max) out.push(path.join(d, e.name));
    for (const e of list) if (e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules") go(path.join(d, e.name));
  };
  go(folder);
  return out;
}
const fits = (g: string) => new RegExp(`^${g.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i");

/** Tool: a text, a name, a number or a reference in one file, some files or all of them. */
export async function search_files(a: { query: string; path?: string; paths?: string[] | string; folder?: string; pattern?: string; max_results?: number; meaning?: boolean }, say?: (t: string) => void, signal?: AbortSignal): Promise<ToolOutput> {
  const query = String(a.query ?? "").trim();
  if (!flat(query)) return { text: "ERROR: give query: the text, name or number to search" };
  const max = Math.min(upTo(200, 5000), Math.max(1, Number(a.max_results) || upTo(40, 100)));
  const named = [a.path, ...(Array.isArray(a.paths) ? a.paths : a.paths ? [a.paths] : [])].filter(Boolean).map(String);
  let files: string[] = [];
  for (const n of named) {
    const p = workPath(n);
    if (!fs.existsSync(p)) {
      // Named without its extension.
      const like = filesOf(WORK).filter((f) => path.parse(f).name.toLowerCase() === path.parse(n).name.toLowerCase());
      if (!like.length) return { text: `ERROR: file not found: ${n}. Use find_files.` };
      files.push(like[0]);
    } else files.push(...(fs.statSync(p).isDirectory() ? filesOf(p) : [p]));
  }
  if (!named.length) {
    files = filesOf(a.folder ? workPath(a.folder) : WORK);
    if (a.pattern) files = files.filter((p) => fits(a.pattern!.includes("*") ? a.pattern! : `*${a.pattern}*`).test(path.basename(p)));
    // The small and recent ones first: most answers come at once.
    files = files.map((p) => ({ p, s: fs.statSync(p) })).filter((x) => x.s.size < 60e6).sort((x, y) => Number(x.s.size > 3e6) - Number(y.s.size > 3e6) || y.s.mtimeMs - x.s.mtimeMs).map((x) => x.p);
  }
  // What says the same in other words, when the small model for it is installed. A number or a reference is written or it is not.
  const near = async () => {
    if (!(await meaningReady())) return "";
    try {
      tidyMeaning();
      const r = await byMeaning(query, files, (p) => readApart<Piece[]>("pieces", { path: p }, 60_000), { ms: named.length ? 90_000 : 45_000, most: upTo(6, 15), say, signal });
      return `${r.hits.length ? `\nClose in MEANING, the nearest first (other words: read them and judge whether they answer):\n${nearLines(r.hits, upTo(500, 1400))}` : "\nNothing close in meaning either."}${r.left ? `\n(${r.left} file(s) not read for the meaning yet: ask again to go on)` : ""}`;
    } catch (e: any) {
      return signal?.aborted ? "" : `\n(The search by meaning did not work: ${String(e?.message ?? e).slice(0, 150)})`;
    }
  };
  const words = /\p{L}{3}/u.test(query) && !/^\S*\d\S*$/.test(query);
  if (a.meaning === true && words) {
    const t = await near();
    if (t) return { text: `"${query}", by meaning, in ${files.length === 1 ? rel(files[0]) : `${files.length} files`}:${t}` };
  }
  const until = Date.now() + (named.length ? 120_000 : 40_000);
  const found: Array<{ p: string; r: FileHits }> = [];
  const close: string[] = [];
  const failed: string[] = [];
  let lines = 0, done = 0;
  for (const p of files) {
    if (Date.now() > until) break;
    done++;
    try {
      const r = await readApart<FileHits>("search", { path: p, query, max }, named.length ? 60_000 : 10_000);
      lines += r.searched;
      if (r.total) found.push({ p, r });
      else if (r.close.length && close.length < 8) close.push(`${rel(p)}:`, ...r.close);
      if (!r.searched && named.length) failed.push(`${rel(p)} has no text (a scan or an empty file)`);
    } catch (err: any) {
      failed.push(`${rel(p)} could not be searched: ${String(err?.message ?? err).replace(/^.*?could not be read: /, "")}`);
    }
  }
  // The words as written before the words in any order.
  found.sort((x, y) => Number(y.r.exact) - Number(x.r.exact));
  const later = files.length - done ? `\n(${files.length - done} more files were not searched: it was taking too long. Give path, folder or pattern.)` : "";
  const bad = failed.length ? `\n${failed.slice(0, upTo(6)).join("\n")}${failed.length > upTo(6) ? `\n… and ${failed.length - 6} more files` : ""}` : "";
  const where = files.length === 1 ? rel(files[0]) : `${done - failed.length} files`;
  if (!found.length)
    return { text: `"${query}" is NOT written in ${where} (${lines} lines searched).${bad}${close.length ? `\nNearly the same, perhaps a typing mistake (ask the user):\n${close.join("\n")}` : ""}${later}${words ? await near() : ""}` };
  const total = found.reduce((n, f) => n + f.r.total, 0);
  let left = max;
  const parts = found.map(({ p, r }) => {
    const l = r.lines.slice(0, Math.max(0, left));
    left -= l.length;
    return l.length ? `${rel(p)}${r.exact ? "" : " (all the words, not in this order)"}:\n${l.join("\n")}` : "";
  }).filter(Boolean);
  return { text: `"${query}" found: ${total} line(s) in ${found.length > 12 ? `${found.length} files` : found.map((f) => `${rel(f.p)} (${f.r.total})`).join(", ")}.\n${given(parts.join("\n"), 14_000)}${total > max ? `\n(the first ${max} are shown; max_results for more, or filter_excel / run_code to take them all)` : ""}${bad}${later}` };
}

/** Tool: what is in a file, before reading it. */
export async function file_outline(a: { path: string }): Promise<ToolOutput> {
  const p = workPath(String(a.path ?? ""));
  if (!a.path || !fs.existsSync(p)) return { text: `ERROR: file not found: ${a.path}. Use find_files.` };
  if (!SEARCHED.test(p) && !CLI) return { text: `ERROR: ${path.extname(p)} files have no text to describe.` };
  return { text: `${rel(p)} (${Math.max(1, Math.round(fs.statSync(p).size / 1000))} KB)\n${await readApart<string>("outline", { path: p })}\nTo find something in it: search_files with path and query. To read a part: read_document with find.` };
}
