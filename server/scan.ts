/**
 * Scanned pages are read by PaddleOCR-VL 1.8 (PaddlePaddle, Apache 2.0), on this computer. Docling says where each text and each
 * table of the page is; PaddleOCR-VL reads them one by one. What it reads is kept with the page (docling.ts): read once.
 */
import fs from "node:fs";
import path from "node:path";
import { STATE } from "./config.ts";
import { type Crop, dropScanner, fetchScanner, readCrops, scannerHere } from "./darija.ts";
import { figure, oddCells, TOTAL } from "./columns.ts";
import { type PdfBlock, type PdfPage, readerOnce } from "./docling.ts";

const OFF = path.join(STATE, "scan-off"), BEST = path.join(STATE, "scan-best");
/** Without a graphics card a page takes about a minute: in a longer file only the tables are read again. */
const PAGES_WITHOUT_CARD = 6;
export const SCAN_MODEL = "PaddleOCR-VL 1.8";

let step = "", error = "", installing: Promise<void> | null = null, failedAt = 0;
/** "Best accuracy": every text of every page is read by it, and each table cell by cell. Slower. Off: tables are always read whole. */
export const scanBest = () => fs.existsSync(BEST);
export function setBest(on: boolean) {
  fs.mkdirSync(STATE, { recursive: true });
  if (on) fs.writeFileSync(BEST, "");
  else fs.rmSync(BEST, { force: true });
}
export function scanState() {
  const m = scannerHere();
  return { status: !m.possible ? "unsupported" : fs.existsSync(OFF) ? "off" : installing ? "installing" : m.here ? "ready" : "no", step, error, best: scanBest() };
}
/** Scans are read with it: it is here, or it will be downloaded for the first one. After a failure the next try waits a little. */
export const scanOn = () => ["ready", "no", "installing"].includes(scanState().status) && Date.now() - failedAt > 10 * 60_000;
export function installScan(onStatus?: (s: string) => void): Promise<void> {
  fs.rmSync(OFF, { force: true });
  failedAt = 0;
  if (scannerHere().here) return Promise.resolve();
  installing ??= fetchScanner((s) => { step = s; onStatus?.(s); }).then(() => { error = ""; }, (e) => { error = e instanceof Error ? e.message : String(e); throw e; }).finally(() => { installing = null; step = ""; });
  installing.catch(() => {});
  return installing;
}
export async function removeScan() {
  if (installing) throw new Error("it is being installed: try again when it is finished");
  await dropScanner();
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(OFF, "");
}

type Ask = (c: Crop) => Promise<{ text: string; whole: boolean } | null>;
const AR = /[\u0600-\u06ff]/;
const SUPER: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³" };
/** The few formula marks it writes around "m²" or "%", the spaces, the lines of one paragraph. */
const plain = (s: string) => s.replace(/\$\s*\^\s*\{?\s*([0-3])\s*\}?\s*\$/g, (_, n) => SUPER[n]).replace(/\\\(\s*([\d\s.,]+)\s*(\\?%)?\s*\\\)|\$\s*([\d\s.,]+)\s*(\\?%)?\s*\$/g, (_, a, b, c, d) => `${(a ?? c).trim()}${b || d ? "%" : ""}`).replace(/\\%/g, "%").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640]/g, "").replace(/\s+/g, " ").trim();
/** The same words without end: the model lost its place. */
const loops = (s: string) => /(.{2,60}?)(?:\s*\1){7,}/su.test(s.slice(0, 20_000));

/** <fcel> a cell, <ecel> an empty one, <lcel> joined with its left, <ucel> with the one above, <xcel> with both, <nl> the end of a row. */
export function tableOf(text: string): { rows: string[][]; joined: Array<[number, number, number, number]> } | null {
  const marks: string[][] = [[]], rows: string[][] = [[]];
  for (const m of text.matchAll(/<(fcel|ecel|lcel|ucel|xcel|nl)>([^<]*(?:<(?!(?:fcel|ecel|lcel|ucel|xcel|nl)>)[^<]*)*)/g)) {
    if (m[1] === "nl") { marks.push([]), rows.push([]); continue; }
    marks.at(-1)!.push(m[1]);
    rows.at(-1)!.push(plain(m[2]));
  }
  while (rows.length && !rows.at(-1)!.length) rows.pop(), marks.pop();
  const wide = Math.max(0, ...rows.map((r) => r.length));
  if (rows.length < 2 || wide < 2 || rows.some((r) => !r.length)) return null;
  rows.forEach((r, i) => { while (r.length < wide) r.push(""), marks[i].push("ecel"); });
  const joined: Array<[number, number, number, number]> = [];
  for (let r = 0; r < rows.length; r++) for (let c = 0; c < wide; c++) {
    if (marks[r][c] !== "fcel" && marks[r][c] !== "ecel") continue;
    let w = 1, h = 1;
    while (c + w < wide && marks[r][c + w] === "lcel") w++;
    while (r + h < rows.length && marks[r + h][c] === "ucel") h++;
    if (w * h < 2) continue;
    joined.push([r, c, h, w]);
    for (let i = r; i < r + h; i++) for (let k = c; k < c + w; k++) rows[i][k] = rows[r][c];
  }
  return { rows, joined };
}

const digits = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/\D/g, "");
const key = (s: string) => s.replace(/[\s.,;:()\-–—_%]/g, "").toLowerCase();
const letters = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}]/gu, "");
/** The words of the last table that the first reader read differently (lookAgain settles them). */
let other: Array<[number, number, string]> = [];
/** What was read takes the place of the first reading, when it can be trusted. */
export function take(b: PdfBlock, text: string, whole: boolean): boolean {
  if (!whole || loops(text)) return false;
  if (b.type !== "table") {
    const t = plain(text.replace(/<[a-z_|/]+>/gi, " ")), before = b.text ?? "";
    if (!t || t.length < before.length * 0.5 || t.length > before.length * 3 + 60) return false;
    // The mark of a line of a list is kept apart.
    b.text = b.mark && t.startsWith(b.mark) ? t.slice(b.mark.length).trim() : t;
    return true;
  }
  const old = b.rows ?? [], t = fitted(tableOf(text), old);
  if (!t || t.rows.length < old.length * 0.6) return false;
  settle(b, t);
  return true;
}
type Read = { rows: string[][]; joined: Array<[number, number, number, number]> };
const packed = (s: string) => s.replace(/\s/g, "");
/** It leaves out the end of a line inside a cell: "التقليديةالخدماتية". The spaces are where the other reading has them. */
export function spaced(x: string, from: string): string {
  const a = [...packed(x)], b = [...from.trim().replace(/\s+/g, " ")];
  if (a.length !== b.filter((c) => c !== " ").length || x.split(" ").length >= from.trim().split(/\s+/).length) return x;
  let i = 0;
  return b.map((c) => (c === " " ? " " : a[i++])).join("");
}
/** The same way round and the same columns as the first reading. */
function fitted(read: Read | null, old: string[][]): Read | null {
  if (!read) return null;
  let t: Read = read;
  // The edge of a photo gives columns with nothing in them.
  while (old[0] && t.rows[0].length > old[0].length) {
    const { rows, joined } = t, last: number = rows[0].length - 1, c = [0, last].find((k) => rows.every((r) => !r[k]));
    if (c === undefined) break;
    t = { rows: rows.map((r) => r.filter((_, k) => k !== c)), joined: joined.filter(([, k, , w]) => c < k || c >= k + w).map(([r, k, h, w]) => [r, k > c ? k - 1 : k, h, w]) };
  }
  const now = t, flipped: Read = { rows: now.rows.map((r) => [...r].reverse()), joined: now.joined.map(([r, c, h, w]) => [r, now.rows[0].length - c - w, h, w]) };
  // An Arabic table begins at the right: as the first reading had it, else by its letters.
  const alike = (g: string[][]) => g.reduce((n, r, i) => n + r.filter((x, k) => x && key(x) === key(old[i]?.[k] ?? "")).length, 0);
  const a = alike(now.rows), z = alike(flipped.rows), words = now.rows.flat().filter((x) => /\p{L}/u.test(x));
  return (a !== z ? z > a : words.filter((x) => AR.test(x)).length * 2 > words.length) ? flipped : now;
}
/** Which row of the first reading each new row is (-1: none): one of them may have a row more, cut at the edge of the page. */
export function paired(now: string[][], old: string[][]): number[] {
  if (now.length === old.length) return now.map((_, i) => i);
  const like = now.map((r) => { const k = r.map(key); return old.map((o) => { const n = k.filter(Boolean).length, same = k.filter((x, c) => x && x === key(o[c] ?? "")).length; return n && same * 2 >= n ? same / n : 0; }); });
  const best = Array.from({ length: now.length + 1 }, () => new Array<number>(old.length + 1).fill(0));
  for (let i = now.length - 1; i >= 0; i--) for (let j = old.length - 1; j >= 0; j--) best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], like[i][j] ? like[i][j] + best[i + 1][j + 1] : 0);
  const out = now.map(() => -1);
  for (let i = 0, j = 0; i < now.length && j < old.length; ) {
    if (like[i][j] && best[i][j] === like[i][j] + best[i + 1][j + 1]) out[i++] = j++;
    else if (best[i][j] === best[i + 1][j]) i++;
    else j++;
  }
  return out;
}
let pairs: number[] = [];
/** The new reading takes the place of the old one; what the two say differently is kept to be looked at. */
function settle(b: PdfBlock, now: Read) {
  const old = b.rows ?? [], same = old.length === now.rows.length && old[0]?.length === now.rows[0].length;
  pairs = old[0]?.length === now.rows[0].length ? paired(now.rows, old) : now.rows.map(() => -1);
  const was = (i: number, k: number) => old[pairs[i]]?.[k] ?? "";
  now.rows = now.rows.map((r, i) => r.map((x, k) => spaced(x, was(i, k))));
  const differ = (part: (s: string) => string, more: (x: string, o: string) => boolean = () => true) => now.rows.flatMap((r, i) => r.flatMap((x, k) => { const o = was(i, k); return part(x) && part(o) && part(x) !== part(o) && more(x, o) ? [[i, k, o] as [number, number, string]] : []; }));
  // Two readers, one figure: where they differ, somebody must look at the paper. The same for a word: "سبدي" and "سيدي".
  b.doubt = differ(digits);
  other = differ(letters, (x, o) => digits(x) === digits(o));
  if (!same) b.cols = null;
  const top = now.joined.filter(([r]) => r === 0).map(([, , h]) => h), heads = Math.min(3, now.rows.length - 1, Math.max(1, ...top));
  b.heads = same && b.heads?.length ? b.heads : Array.from({ length: heads }, (_, i) => i);
  b.rows = now.rows;
  b.joined = now.joined;
}

/** Small marks that are not on the paper: a lone vowel in a word; the hamza of a long text that comes back all along a column. Names (short) stay as read. */
export function steady(rows: string[][]) {
  const bare = (x: string) => x.replace(/[\u064b-\u0652]/g, ""), same = (x: string) => bare(x).replace(/[أإآ]/g, "ا");
  for (const r of rows) r.forEach((x, k) => { const n = x.length - bare(x).length; if (n && n * 8 < letters(x).length) r[k] = bare(x); });
  for (let c = 0; c < (rows[0]?.length ?? 0); c++) {
    const seen = new Map<string, Map<string, number>>();
    for (const r of rows) if (AR.test(r[c]) && r[c].split(" ").length >= 4) { const m = seen.get(same(r[c])) ?? new Map<string, number>(); seen.set(same(r[c]), m.set(r[c], (m.get(r[c]) ?? 0) + 1)); }
    for (const r of rows) {
      const m = seen.get(same(r[c]));
      if (!m || m.size < 2) continue;
      const [[best, n], [, next]] = [...m].sort((a, b) => b[1] - a[1]);
      if (n >= 3 && n > next) r[c] = best;
    }
  }
}

/** A crowded table is read a few rows at a time: whole, its letters would be too small for the model (a million points at once). */
export function bands(b: PdfBlock, best = false): Array<[number, number]> {
  const rows = b.rows ?? [], n = rows.length, letters = rows.flat().join("").length;
  const many = Math.min(Math.ceil((letters * (best ? 700 : 450)) / 1e6), Math.floor(n / 3));
  // Only when it is known where each row is, and no cell goes over several rows below the titles.
  const known = new Set((b.cells ?? []).map((c) => c[0])), heads = b.heads?.length ?? 1;
  if (many < 2 || known.size < n || (b.joined ?? []).some(([r, , h]) => h > 1 && r + h > heads)) return [[0, n]];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < many; i++) out.push([Math.round((i * n) / many), Math.round(((i + 1) * n) / many)]);
  if (out[0][1] < heads) out[0][1] = out[1][0] = heads;
  return out;
}
const POINTS = 1.3e6;
/** One table: whole, or band by band. A band that does not fit keeps the first reading. */
async function readTable(b: PdfBlock, file: string, ask: Ask, best: boolean, tell: (part: number) => void): Promise<boolean> {
  const old = b.rows ?? [], cells = b.cells ?? [], made: string[] = [], png = fs.readFileSync(file).subarray(0, 24), W = png.readUInt32BE(16), H = png.readUInt32BE(20);
  const whole = async () => {
    const f = `${file}.whole.png`;
    made.push(f);
    await readerOnce({ cut: file, parts: [[0, 0, 0, 0, f, Math.min(1, Math.sqrt(POINTS / (W * H)))]] });
    const got = await ask({ file: f, table: true });
    return !!got && take(b, got.text, got.whole);
  };
  try {
    const list = bands(b, best);
    if (list.length < 2) return await whole();
    const parts = list.map(([from, to], i) => {
      const inside = cells.filter((c) => c[0] >= from && c[0] < to), t = Math.max(0, Math.min(...inside.map((c) => c[3])) - 2), z = Math.min(H, Math.max(...inside.map((c) => c[5])) + 2), f = `${file}.b${i}.png`;
      made.push(f);
      return [0, t, W, z, f, Math.min(1.5, Math.sqrt(POINTS / (W * (z - t))))];
    });
    await readerOnce({ cut: file, parts });
    const now: Read = { rows: [], joined: [] };
    let good = 0;
    for (const [i, [from, to]] of list.entries()) {
      const first = old.slice(from, to), got = await ask({ file: String(parts[i][4]), table: true });
      const t = got?.whole && !loops(got.text) ? fitted(tableOf(got.text), first) : null;
      if (t && t.rows.length === first.length && t.rows[0].length === first[0].length) good++, now.rows.push(...t.rows), now.joined.push(...t.joined.map(([r, c, h, w]) => [r + from, c, h, w] as [number, number, number, number]));
      else now.rows.push(...first.map((r) => [...r])), now.joined.push(...(b.joined ?? []).filter(([r]) => r >= from && r < to));
      tell((i + 1) / list.length);
    }
    if (good * 2 < list.length) return await whole();
    settle(b, now);
    return true;
  } finally {
    for (const f of made) fs.rmSync(f, { force: true });
  }
}

/** The last row is a total: a column that does not add up has a wrong figure. When one other reading makes it right, that one was right. */
export function addUp(b: PdfBlock) {
  const rows = b.rows ?? [], end = rows.length - 1, from = Math.max(0, ...(b.heads ?? [0])) + 1;
  const totals = rows.flatMap((r, i) => (i >= from && r.some((x) => TOTAL.test(x.trim())) ? [i] : []));
  // Totals in the middle: what is added is not clear.
  if (totals.length !== 1 || totals[0] !== end || end - from < 2) return;
  for (let c = 0; c < rows[0].length; c++) {
    const col = rows.slice(from).map((r) => figure(r[c])), said = col.at(-1);
    if (said == null || col.slice(0, -1).some((x, i) => x === null && /\d/.test(rows[from + i][c]))) continue;
    const parts = col.slice(0, -1).map((x) => x ?? 0), sum = parts.reduce((n, x) => n + x, 0), near = (x: number, y: number) => Math.abs(x - y) < 0.011;
    if (parts.filter(Boolean).length < 2) continue;
    const mine = (b.doubt ?? []).filter((d) => d[1] === c);
    if (near(sum, said)) {
      // It adds up: these figures are right.
      b.doubt = (b.doubt ?? []).filter((d) => d[1] !== c);
      continue;
    }
    const fits = mine.filter(([r, , other]) => { const o = figure(other), was = col[r - from]; return o !== null && was != null && (r === end ? near(sum, o) : near(sum - was + o, said)); });
    if (fits.length === 1) {
      const [r, , other] = fits[0];
      fits[0][2] = rows[r][c];
      rows[r][c] = other;
      // An average or a rate at the foot of a column is no sum: only a near miss is told.
    } else if (Math.abs(sum - said) <= Math.abs(said) * 0.2) (b.doubt ??= []).some((d) => d[0] === end && d[1] === c) || b.doubt.push([end, c, `Σ ${Number(sum.toFixed(2)).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ")}`]);
  }
}

/** Each cell alone, in its frame: it cannot invent or repeat a line of the table, and small letters are read as they are. False when it cannot be done. */
async function readCells(b: PdfBlock, file: string, ask: Ask, atOnce: number, tell: (part: number) => void): Promise<boolean> {
  const old = b.rows ?? [], cells = (b.cells ?? []).filter(([r, c]) => old[r]?.[c] !== undefined), made: string[] = [];
  if (!cells.length || new Set(cells.map((c) => c[0])).size < old.length) return false;
  const cut = async (list: number[][], k: number, tag: string) => {
    const files = list.map(([r, c]) => `${file}.${tag}${r}-${c}.png`);
    made.push(...files);
    await readerOnce({ cut: file, cells: true, parts: list.map(([, , l, t, r, z], i) => [l, t, r, z, files[i], k]) });
    return files;
  };
  const one = async (f: string) => { const got = await ask({ file: f, table: false }); return got?.whole && !loops(got.text) ? plain(got.text).replace(/\s*\n\s*/g, " ").replace(/ {2,}/g, " ").trim() : ""; };
  /** Read a few at the same time on a graphics card, given in their order. */
  const readAll = async (list: string[], each: () => void) => {
    const out: string[] = [];
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(atOnce, list.length) }, async () => { for (let i = next++; i < list.length; i = next++) (out[i] = await one(list[i])), each(); }));
    return out;
  };
  try {
    const rows = old.map((r) => [...r]), doubt: Array<[number, number, string]> = [], files = await cut(cells, 1, "c");
    let good = 0, seen = 0;
    const texts = await readAll(files, () => tell(++seen / cells.length));
    for (const [i, [r, c]] of cells.entries()) {
      const now = texts[i], was = old[r][c];
      if (!now) continue;
      good++;
      rows[r][c] = spaced(now, was);
      const [a, o] = [digits(now), digits(was)], [la, lo] = [letters(now), letters(was)];
      // Another figure than the first reader, or a good part of the text that only the first one saw.
      if ((a && o && a !== o) || (o && !a) || lo.length > la.length * 1.25 + 2) doubt.push([r, c, was]);
      // A cell over several columns or rows.
      const wide = (b.joined ?? []).find((j) => j[0] === r && j[1] === c);
      if (wide) for (let y = r; y < r + wide[2]; y++) for (let x = c; x < c + wide[3]; x++) if (was && old[y]?.[x] === was) rows[y][x] = rows[r][c];
    }
    if (good * 2 < cells.length) return false;
    // Where the two differ it is looked at once more, larger: twice the same is believed.
    const again = cells.filter(([r, c]) => doubt.some((d) => d[0] === r && d[1] === c)).slice(0, 60), larger = again.length ? await cut(again, 1.6, "d") : [], thirds = await readAll(larger, () => {});
    for (const [i, [r, c]] of again.entries()) {
      const third = thirds[i], d = doubt.find((x) => x[0] === r && x[1] === c)!, long = letters(d[2]).length > letters(rows[r][c]).length * 1.25 + 2;
      if (!third) continue;
      if (long && letters(third).length > letters(rows[r][c]).length) rows[r][c] = third;
      if (digits(third) === digits(rows[r][c]) && !(letters(d[2]).length > letters(rows[r][c]).length * 1.25 + 2)) doubt.splice(doubt.indexOf(d), 1);
      // Only a cell that is a number: in a text the first reader puts the spaces in the wrong places, and it stays a doubt.
      else if (digits(third) === digits(d[2]) && !long && letters(d[2]).replace(/\d/g, "").length < 4) [rows[r][c], d[2]] = [d[2], rows[r][c]];
    }
    b.rows = rows;
    b.doubt = doubt;
    return true;
  } finally {
    for (const f of made) fs.rmSync(f, { force: true });
  }
}

/** The pieces are read a few at the same time on a graphics card; the answers come in their order. */
async function askAll(files: string[], ask: Ask, atOnce: number) {
  const out: Awaited<ReturnType<Ask>>[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, files.length) }, async () => { for (let i = next++; i < files.length; i = next++) out[i] = await ask({ file: files[i], table: false }); }));
  return out;
}

/** Each figure that is not sure is looked at again, alone and larger; with best accuracy the whole table is read twice. */
async function lookAgain(b: PdfBlock, file: string, ask: Ask, atOnce: number, best: boolean, words: Array<[number, number, string]>) {
  const made: string[] = [], piece = (n: string) => { const f = `${file}.${n}.png`; made.push(f); return f; };
  try {
    if (best) {
      const f = piece("again"), png = fs.readFileSync(file).subarray(0, 24);
      await readerOnce({ cut: file, parts: [[0, 0, 0, 0, f, 0.85 * Math.min(1, Math.sqrt(POINTS / (png.readUInt32BE(16) * png.readUInt32BE(20))))]] });
      const got = await ask({ file: f, table: true }), t = got?.whole ? fitted(tableOf(got.text), b.rows!) : null;
      if (t && t.rows.length === b.rows!.length && t.rows[0].length === b.rows![0].length) {
        t.rows.forEach((r, i) => r.forEach((x, k) => { const [n, o] = [digits(b.rows![i][k]), digits(x)]; if (n !== o && !(b.doubt ??= []).some((d) => d[0] === i && d[1] === k)) b.doubt.push([i, k, x || "—"]); }));
      }
    }
    // Where a cell is, is known only for the rows that the two readers saw.
    const at = new Map((b.cells ?? []).map((c) => [`${c[0]} ${c[1]}`, c])), rows = b.rows!;
    // The same word read in two ways all along a column is looked at once.
    const groups = new Map<string, Array<[number, number, string]>>();
    for (const d of words) { const k = `${letters(rows[d[0]][d[1]])}|${letters(d[2])}`; groups.set(k, [...(groups.get(k) ?? []), d]); }
    const list = [...(b.doubt ?? []).slice(0, 40).map((d) => ({ d, all: null })), ...[...groups.values()].slice(0, 40).map((all) => ({ d: all[0], all }))]
      .flatMap((x) => { const c = at.get(`${pairs[x.d[0]]} ${x.d[1]}`); return c ? [{ ...x, c, f: piece(`${x.d[0]}-${x.d[1]}${x.all ? "w" : ""}`) }] : []; });
    if (list.length) {
      await readerOnce({ cut: file, parts: list.map(({ c, f }) => [c[2], c[3], c[4], c[5], f, 0]) });
      const read = await askAll(list.map((x) => x.f), ask, atOnce);
      for (const [i, { d, all }] of list.entries()) {
        const got = read[i], alone = got?.whole ? plain(got.text) : "", now = rows[d[0]][d[1]];
        // Three readings: two that say the same are believed.
        if (all) {
          if (letters(alone) === letters(d[2])) for (const [r, c, was] of all) rows[r][c] = was;
          else if (letters(alone) === letters(now)) for (const [r, c] of all) rows[r][c] = spaced(rows[r][c], alone);
        } else if (digits(alone) === digits(now)) b.doubt = b.doubt!.filter((x) => x !== d);
        else if (digits(alone) === digits(d[2])) rows[d[0]][d[1]] = d[2], d[2] = now;
      }
    }
  } catch { /* the first reading stays, with its doubts */ } finally {
    for (const f of made) fs.rmSync(f, { force: true });
  }
}

/** A cell that does not fit its column is looked at once more, larger. Another reading that fits is only suggested: nothing is changed. */
async function columnsAgain(b: PdfBlock, file: string, ask: Ask, atOnce: number, rowOf: (r: number) => number | undefined) {
  const rows = b.rows ?? [], from = Math.max(0, ...(b.heads ?? [0])), at = new Map((b.cells ?? []).map((c) => [`${c[0]} ${c[1]}`, c])), end = rows.length - 1;
  const list = oddCells(rows.slice(from)).flatMap((o) => {
    const r = o.r + from, c = at.get(`${rowOf(r)} ${o.c}`);
    return c && !(r === end && rows[r].some((x) => TOTAL.test(x.trim()))) && !(b.doubt ?? []).some((d) => d[0] === r && d[1] === o.c) ? [{ r, c, k: o.c, f: `${file}.o${r}-${o.c}.png` }] : [];
  }).slice(0, 20);
  if (!list.length) return;
  try {
    await readerOnce({ cut: file, parts: list.map(({ c, f }) => [c[2], c[3], c[4], c[5], f, 1.6]) });
    const read = await askAll(list.map((x) => x.f), ask, atOnce);
    for (const [i, { r, k }] of list.entries()) {
      const got = read[i], now = got?.whole && !loops(got.text) ? plain(got.text).replace(/\s+/g, " ").trim() : "";
      if (!now || digits(now) + letters(now) === digits(rows[r][k]) + letters(rows[r][k])) continue;
      // Written with a sign that no other cell of the column has: it is not a better reading.
      const signs = new Set(rows.slice(from + 1).flatMap((x, i) => (i + from + 1 === r ? [] : [...(x[k] ?? "")]))), odd = [...now].some((x) => !/[\p{L}\p{N}\s]/u.test(x) && !signs.has(x));
      if (odd) continue;
      const tried = rows.slice(from).map((x, i) => (i + from === r ? x.map((v, c) => (c === k ? now : v)) : x));
      if (!oddCells(tried).some((o) => o.r + from === r && o.c === k)) (b.doubt ??= []).push([r, k, now]);
    }
  } catch { /* it stays marked, without a suggestion */ } finally {
    for (const { f } of list) fs.rmSync(f, { force: true });
  }
}

/** Is this page still to be read by PaddleOCR-VL? */
export const waits = (pg: PdfPage) => pg.blocks.some((b) => b.crop);
/** Reads the texts and the tables of these pages; save is called for each page that is done. */
export async function readScans(pages: PdfPage[], name: string, save: (pg: PdfPage) => void, onStatus?: (s: string) => void, signal?: AbortSignal): Promise<void> {
  const of = new Map<string, { b: PdfBlock; pg: PdfPage }>(), total = pages.length;
  for (const pg of pages) for (const b of pg.blocks) if (b.crop) of.set(b.crop, { b, pg });
  let asked = new Set<string>();
  const best = scanBest(), sizeOf = (b: PdfBlock) => (b.type === "table" && b.grid ? b.cells?.length ?? 0 : 0);
  const finish = (pg: PdfPage) => {
    if (pg.blocks.some((b) => b.crop && asked.has(b.crop))) return;
    let part = false;
    for (const b of pg.blocks) if (b.crop) fs.rmSync(b.crop, { force: true }), (b.type !== "table" && !b.read && b.text && (part = true)), delete b.crop, delete b.cells, delete b.grid;
    pg.by = SCAN_MODEL;
    if (part) pg.part = true;
    else delete pg.part;
    save(pg);
  };
  try {
    if (!scannerHere().here) await installScan((s) => onStatus?.(s));
    await readCrops((onCard) => {
      const list: Crop[] = [...of].filter(([f, { b }]) => fs.existsSync(f) && (onCard || best || total <= PAGES_WITHOUT_CARD || b.type === "table")).map(([file, { b }]) => ({ file, table: b.type === "table", later: b.type === "table" }));
      asked = new Set(list.map((c) => c.file).filter((f) => of.get(f)!.b.crop));
      for (const pg of pages) if (waits(pg)) finish(pg);
      return list;
    }, (s) => onStatus?.(s), async (c, text, whole, done, all, ask, atOnce) => {
      const { b, pg } = of.get(c.file)!;
      // What is really done with this table is said.
      let how = b.type !== "table" ? "" : best && sizeOf(b) ? ", table cell by cell" : ", whole table";
      const at = (n: number) => onStatus?.(`${SCAN_MODEL} reads ${name}: ${Math.floor((100 * n) / all)}% (page ${pg.page}${how})`);
      const cells = best && sizeOf(b) && await readCells(b, c.file, ask, atOnce, (x) => at(done - 1 + x * 0.98));
      if (!cells && how) how = ", whole table";
      if (cells) {
        b.read = true;
        steady(b.rows!), addUp(b);
        await columnsAgain(b, c.file, ask, atOnce, (r) => r);
      }
      else if (b.type === "table" ? await readTable(b, c.file, ask, best, (x) => at(done - 1 + x * 0.9)) : take(b, text, whole)) {
        b.read = true;
        if (b.rows) await lookAgain(b, c.file, ask, atOnce, best, other), steady(b.rows), addUp(b), await columnsAgain(b, c.file, ask, atOnce, (r) => pairs[r]);
      }
      asked.delete(c.file);
      finish(pg);
      at(done);
    }, signal);
  } catch (e) {
    if (!signal?.aborted) failedAt = Date.now(), error = e instanceof Error ? e.message : String(e);
    throw e;
  }
}
