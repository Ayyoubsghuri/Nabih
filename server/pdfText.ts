/** Text of a PDF with its tables: the columns are told by where the words are on the page, also when a cell is empty. */
import fs from "fs";
import { type PdfPage, doclingPages } from "./docling.ts";
import { figureRows } from "./pdfFigures.ts";
import { type Block, isLabel, mdRows } from "./tableShape.ts";

interface Piece { s: string; x: number; end: number }
interface Line { y: number; cells: Piece[]; text: string; rtl: boolean }
const AR = /[\u0600-\u06FF\uFB50-\uFEFF]/;
/** Many PDF files give "لا" backwards: "االسم" for "الاسم". No Arabic word starts like that. */
export const lamAlef = (s: string) => s.replace(/(?<![\u0600-\u06FF])([وبفك]?)ا([اأإآ])ل/g, "$1ال$2");
const mid = (l: number[]) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)] ?? 0;

/** Where two columns touch: many lines, with other words in each, end and begin again at the same two places. */
function touching(rows: Array<{ y: number; h: number; items: Piece[] }>): Array<{ end: number; x: number; top: number; low: number }> {
  const met = new Map<string, { end: number; x: number; n: number; from: Set<number>; to: Set<number>; left: Set<string>; right: Set<string>; long: number; top: number; low: number }>();
  for (const r of rows) {
    const l = [...r.items].sort((a, b) => a.x - b.x);
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1], l[i]];
      if (b.x - a.end > Math.max(7, r.h * 0.75) || b.x - a.end < 0.5) continue;
      const key = `${Math.round(a.end / 2)}|${Math.round(b.x / 2)}`;
      const m = met.get(key) ?? { end: a.end, x: b.x, n: 0, from: new Set(), to: new Set(), left: new Set<string>(), right: new Set<string>(), long: 0, top: r.y, low: r.y };
      met.set(key, m);
      m.n++;
      m.top = Math.max(m.top, r.y);
      m.low = Math.min(m.low, r.y);
      m.from.add(Math.round(a.x));
      m.to.add(Math.round(b.end));
      m.long += Math.max(a.s.length, b.s.length);
      m.left.add(a.s);
      m.right.add(b.s);
    }
  }
  return [...met.values()].filter((m) => m.n >= 5 && m.long / m.n >= 3 && m.long / m.n <= 40 && (Math.max(m.from.size, m.to.size) >= 3 || Math.min(m.left.size, m.right.size) >= 5)
    // In a text, words meet at the same place by chance, here and there; in a table, on most of the lines.
    && m.n >= rows.filter((r) => r.items.length > 1 && r.y <= m.top && r.y >= m.low).length * 0.6);
}

async function linesOf(page: any): Promise<Line[]> {
  const { items } = await page.getTextContent();
  const rows: Array<{ y: number; h: number; items: Array<Piece & { i: number }> }> = [];
  items.forEach((it: any, i: number) => {
    if (!it.str?.trim()) return;
    const [x, y, h] = [it.transform[4], it.transform[5], Math.abs(it.transform[3]) || it.height || 10];
    let r = rows.slice(-60).reverse().find((q) => Math.abs(q.y - y) < Math.min(q.h, h) * 0.45);
    if (!r) rows.push((r = { y, h, items: [] }));
    r.items.push({ s: it.str, x, end: x + it.width, i });
  });
  const seams = touching(rows);
  return rows.sort((a, b) => b.y - a.y).map((r) => {
    const rtl = r.items.filter((p) => AR.test(p.s)).length > r.items.length / 2;
    const sorted = r.items.sort((a, b) => a.x - b.x);
    const groups: Array<typeof sorted> = [];
    let end = -Infinity;
    for (const p of sorted) {
      if (p.x - end > Math.max(7, r.h * 0.75) || !groups.length || seams.some((m) => r.y <= m.top + r.h * 4 && r.y >= m.low - r.h * 4 && p.x > m.x - 1.5 && end < m.end + 1.5 && p.x > end)) groups.push([]);
      groups[groups.length - 1].push(p);
      end = Math.max(end, p.end);
    }
    const cells = groups.map((g): Piece => {
      const ar = g.filter((p) => AR.test(p.s)).length > g.length / 2;
      let s = "", last: Piece | null = null;
      for (const p of ar ? [...g].reverse() : g) {
        const gap = last ? (ar ? last.x - p.end : p.x - last.end) : 0;
        s += (last && gap > r.h * 0.12 && !/\s$/.test(s) ? " " : "") + p.s;
        last = p;
      }
      return { s: lamAlef(s.replace(/\s+/g, " ").trim()), x: g[0].x, end: Math.max(...g.map((p) => p.end)) };
    });
    const order = rtl ? [...cells].reverse() : cells;
    return { y: r.y, cells, rtl, text: order.map((c) => c.s).join("\t") };
  });
}

/** Number of columns → from right to left? The next pages of a list keep the order of the first, where the names are. */
type Sides = Map<number, boolean>;
/** Lines one under the other whose cells stand in the same columns → rows. */
function tableOf(run: Line[], sides: Sides): string[][] | null {
  const counts = new Map<number, number>();
  for (const l of run) if (l.cells.length > 1) counts.set(l.cells.length, (counts.get(l.cells.length) ?? 0) + 1);
  // The most frequent number of cells; or more, when cells are empty here and there and all the others stand under them.
  const [usual] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [0];
  for (const w of [...counts.keys()].filter((k) => k > usual).sort((a, b) => b - a).concat(usual)) {
    const rows = tableWith(run, w, w !== usual || counts.get(w)! < 3, sides);
    if (rows) return rows;
  }
  return null;
}
function tableWith(run: Line[], w: number, strict: boolean, sides: Sides): string[][] | null {
  const full = run.filter((l) => l.cells.length === w);
  if (w < 2 || run.length < 3 || (strict ? w < 3 : full.length < 3)) return null;
  const cols = Array.from({ length: w }, (_, c) => ({ x: Math.min(...full.map((l) => l.cells[c].x)), end: Math.max(...full.map((l) => l.cells[c].end)) }));
  // In a paragraph spread over the width of the page the words do not stand one under the other.
  const spread = (l: number[]) => mid(l.map((v) => Math.abs(v - mid(l))));
  for (let c = 0; c < w; c++) {
    const p = full.map((l) => l.cells[c]);
    if (Math.min(spread(p.map((q) => q.x)), spread(p.map((q) => q.end)), spread(p.map((q) => (q.x + q.end) / 2))) > 4) return null;
    if (c && cols[c].x < cols[c - 1].end - 3) return null;
  }
  const rtl = sides.get(w) ?? (full[0].rtl || run.filter((l) => l.rtl).length > run.length / 2);
  const at = (p: Piece) => {
    let [best, most] = [0, -Infinity];
    cols.forEach((c, i) => {
      const over = Math.min(p.end, c.end) - Math.max(p.x, c.x);
      if (over > most) [best, most] = [i, over];
    });
    return rtl ? w - 1 - best : best;
  };
  if (strict) {
    // Every other cell must stand under one of the columns, alone, at its left, its right or its middle.
    const others = run.filter((l) => l.cells.length > 1 && l.cells.length !== w);
    const good = others.filter((l) => new Set(l.cells.map(at)).size === l.cells.length && l.cells.every((p) => cols.some((c) => Math.min(Math.abs(p.x - c.x), Math.abs(p.end - c.end), Math.abs((p.x + p.end - c.x - c.end) / 2)) < 6)));
    if (full.length + others.length < 3 || good.length < others.length * 0.9 || others.some((l) => l.cells.length < w / 2)) return null;
  }
  const step = mid(run.slice(1).map((l, i) => run[i].y - l.y));
  const rows: string[][] = [];
  run.forEach((l, i) => {
    const row = Array<string>(w).fill("");
    for (const p of rtl ? [...l.cells].reverse() : l.cells) {
      const c = l.cells.length === 1 && w > 2 && p.end - p.x > 0 && at(p) === 0 ? 0 : at(p);
      row[c] = `${row[c]} ${p.s}`.trim();
    }
    // The end of a long cell, written on a second line.
    const near = i > 0 && run[i - 1].y - l.y < step * 0.95;
    if (rows.length && !row[0] && near) row.forEach((v, c) => v && (rows[rows.length - 1][c] = `${rows[rows.length - 1][c]} ${v}`.trim()));
    else rows.push(row);
  });
  if (w === 2 && rows.filter((r) => isLabel(r[0].replace(/\s*[:：]\s*$/, ""))).length < rows.length * 0.6) return null;
  sides.set(w, rtl);
  return rows;
}

function pageBlocks(lines: Line[], where: string, sides: Sides): Block[] {
  const out: Block[] = [];
  const text = (l: Line) => out.push({ text: l.text, at: where });
  for (let i = 0; i < lines.length; ) {
    if (lines[i].cells.length < 2) {
      text(lines[i++]);
      continue;
    }
    // One short line alone inside the table is a title in it or the end of a cell.
    let j = i;
    while (j < lines.length && (lines[j].cells.length > 1 || (lines[j].text.length < 80 && [1, 2].some((k) => lines[j + k]?.cells.length > 1)))) j++;
    let done = false;
    // A paragraph just before or after the table must not hide it.
    for (const [a, b] of [[i, j], [i + 1, j], [i, j - 1], [i + 1, j - 1]]) {
      const rows = b - a >= 3 ? tableOf(lines.slice(a, b), sides) : null;
      if (!rows) continue;
      lines.slice(i, a).forEach(text);
      out.push({ rows, at: where });
      lines.slice(b, j).forEach(text);
      done = true;
      break;
    }
    if (!done) lines.slice(i, j).forEach(text);
    i = j;
  }
  return out;
}

/** A page read by Docling, as blocks. */
function pageOf(d: PdfPage): Block[] {
  const at = `page ${d.page}`;
  return d.blocks.flatMap((b): Block[] => {
    if (b.type === "picture" && !b.rows) {
      // What a chart says can be asked about like a table.
      const rows = figureRows(b);
      if (!rows) return [];
      const title = b.chart?.title ? `: ${b.chart.title}` : "";
      return [{ text: `[Chart (${b.chart!.type})${title}${b.chart && !b.chart.exact ? "; values measured on the picture, approximate" : ""}]`, at, kind: "caption" }, { rows, at, joined: new Map(), heads: new Set([0]), figure: true }];
    }
    if (!b.rows) return [{ text: b.mark ? `${b.mark} ${b.text}` : b.text ?? "", at, kind: b.type }];
    const joined = new Map<number, Set<number>>();
    for (const [r, c, h, w] of b.joined ?? []) for (let i = r; i < r + h; i++) for (let k = c + 1; k < c + w; k++) joined.set(i, (joined.get(i) ?? new Set()).add(k));
    return [{ rows: b.rows, at, joined, heads: new Set(b.heads) }];
  });
}

/** How many characters of text each page has: none on a scan. */
export async function pdfInfo({ path: p }: { path: string }): Promise<number[]> {
  const { PDFParse } = await import("pdf-parse");
  const parser: any = new PDFParse({ data: fs.readFileSync(p) });
  try {
    const doc = await parser.load();
    const out: number[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      // The first pages tell what the file is.
      if (n > 60) { out.push(out[out.length - 1]); continue; }
      const page = await doc.getPage(n);
      out.push((await page.getTextContent()).items.reduce((s: number, i: any) => s + (i.str?.replace(/\s/g, "").length ?? 0), 0));
      page.cleanup();
    }
    return out;
  } finally {
    await parser.destroy();
  }
}

/** The PDF as text with its titles, lists and tables. only: these pages. null when Docling has not read it. */
export async function pdfMarkdown(p: string, only?: number[]): Promise<string | null> {
  const read = doclingPages(p);
  if (!read.size || (only && !only.some((n) => read.has(n)))) return null;
  const { blocks } = await pdfBlocks(p, only);
  let page = "";
  const many = new Set(blocks.map((b) => b.at)).size > 1;
  return blocks.map((b) => {
    const top = many && b.at !== page ? `\n[${(page = b.at ?? "")}]\n` : "";
    if ("rows" in b) return `${top}\n${mdRows(b.rows)}\n`;
    return top + (b.kind === "title" ? `# ${b.text}` : b.kind === "heading" ? `\n## ${b.text}` : b.kind === "list" ? `- ${b.text}` : b.text);
  }).join("\n").trim();
}

export async function pdfBlocks(p: string, only?: number[]): Promise<{ blocks: Block[]; pages: number }> {
  const read = doclingPages(p);
  const { PDFParse } = await import("pdf-parse");
  const parser: any = new PDFParse({ data: fs.readFileSync(p) });
  try {
    const doc = await parser.load();
    const blocks: Block[] = [];
    const sides: Sides = new Map();
    for (let n = 1; n <= doc.numPages; n++) {
      if (only && !only.includes(n)) continue;
      if (read.has(n)) {
        blocks.push(...pageOf(read.get(n)!));
        continue;
      }
      const page = await doc.getPage(n);
      blocks.push(...pageBlocks(await linesOf(page), `page ${n}`, sides));
      page.cleanup();
    }
    return { blocks, pages: doc.numPages };
  } finally {
    await parser.destroy();
  }
}
