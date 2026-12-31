/**
 * Text and tables of a Word file in one pass over its XML. Unlike a full conversion it stays small and fast
 * on documents of tens of thousands of lines or thousands of pictures.
 */
import fs from "fs";
import JSZip from "jszip";
import type { Shape } from "./tableShape.ts";

export type WordBlock = { text: string } | Shape;
/** above: lines of tables at the top of every page, that can name the columns. */
export interface WordText { blocks: WordBlock[]; images: string[]; size: number; above: string[][] }

const plain = (s: string) =>
  s.includes("&")
    ? s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")
    : s;

const linesOf = (c: { text: string[] }) => c.text.flatMap((t) => t.split("\n")).map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
/** Cells of a line that hold the same number of lines (2 or more). */
const manyInOne = (row: Array<{ text: string[] }>) => {
  const n = row.map((c) => linesOf(c).length).filter((x) => x > 1);
  return n.length > 1 && n.every((x) => x === n[0]) ? n[0] : 0;
};
/** …and one of them numbers them (1, 2, 3 or an identity number on each line): so many persons in one line of the table. */
const peopleInOne = (row: Array<{ text: string[]; below: boolean }>) => {
  const n = manyInOne(row);
  const key = (l: string[]) => l.length === n && new Set(l).size === n && (l.every((x) => /^[A-Z]{1,3}[ -]?\d{4,8}$/i.test(x)) || l.every((x, i) => Number(x.replace(/[.)°-]+$/, "")) === Number(l[0].replace(/[.)°-]+$/, "")) + i));
  return n && !row.some((c) => c.below) && row.some((c) => key(linesOf(c))) ? n : 0;
};

export async function wordText(p: string): Promise<WordText> {
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  // The main part has another name in the files of some programs.
  const rels = (await zip.file("_rels/.rels")?.async("string")) ?? "";
  const main = /<Relationship\b[^>]*\/officeDocument"[^>]*>/.exec(rels)?.[0].match(/Target="\/?([^"]+)"/)?.[1] ?? "word/document.xml";
  const part = zip.file(main) ?? zip.file("word/document.xml");
  if (!part) throw new Error("this is not a Word document (.docx), or it is damaged");
  const xml = (await part.async("nodebuffer")).toString("utf-8");

  const blocks: WordBlock[] = [];
  const images: string[] = [];
  let before = "";
  interface Cell { text: string[]; span: number; below: boolean; bold: boolean }
  interface Table { rows: string[][]; row: Cell[]; cell: Cell | null; joined: Map<number, Set<number>>; heads: Set<number>; bold: Map<number, boolean>; first: number; shift: number; after: number; head: boolean; inner: WordBlock[] }
  const tables: Table[] = [];
  const paras: string[] = [];
  let skip = 0;
  const put = (text: string) => {
    const t = text.replace(/[ \t]+\n/g, "\n").trim();
    if (!t) return;
    before = t;
    const cell = tables[tables.length - 1]?.cell;
    if (cell) cell.text.push(t);
    else blocks.push({ text: t });
  };
  const re = /<(\/?)(w:(?:p|r|t|tr|tc|tbl|tab|br|cr|drawing|pict|gridSpan|vMerge|noBreakHyphen|b|tblHeader|gridBefore|gridAfter|moveFrom)|mc:Fallback)(?=[\s>/])([^>]*)>/g;
  for (let m: RegExpExecArray | null; (m = re.exec(xml)); ) {
    const [, close, tag, attrs] = m;
    const alone = attrs.endsWith("/");
    if (tag === "mc:Fallback" || tag === "w:moveFrom") {
      // The same drawing again, for old versions of Word; a text at the place it was moved from.
      if (!alone) skip += close ? -1 : 1;
      continue;
    }
    if (skip > 0) continue;
    const table = tables[tables.length - 1];
    switch (tag) {
      case "w:p":
        if (alone) break;
        if (!close) paras.push("");
        else put(paras.pop() ?? "");
        break;
      case "w:t":
        if (!close && !alone && paras.length) {
          const end = xml.indexOf("<", re.lastIndex);
          paras[paras.length - 1] += plain(xml.slice(re.lastIndex, end < 0 ? undefined : end));
        }
        break;
      case "w:tab":
        // With attributes it is the setting of a tab stop.
        if (paras.length && attrs.replace("/", "").trim() === "") paras[paras.length - 1] += "\t";
        break;
      case "w:br":
      case "w:cr":
        if (paras.length) paras[paras.length - 1] += "\n";
        break;
      case "w:noBreakHyphen":
        if (paras.length) paras[paras.length - 1] += "-";
        break;
      case "w:drawing":
      case "w:pict":
        if (!close) images.push((paras[paras.length - 1] || before).trim().slice(0, 50));
        break;
      case "w:tbl":
        if (!close) tables.push({ rows: [], row: [], cell: null, joined: new Map(), heads: new Set(), bold: new Map(), first: 0, shift: 0, after: 0, head: false, inner: [] });
        else if (table) {
          tables.pop();
          const outer = tables[tables.length - 1]?.cell;
          // Bold on every cell of a line: names of columns; only on the first cell of the lines: names of values.
          const bold = [...table.bold].filter(([, b]) => b).map(([i]) => i);
          if (bold.length && bold.length <= Math.max(2, table.rows.length / 4)) bold.forEach((i) => table.heads.add(i));
          const done: WordBlock[] = table.rows.length
            ? [{ rows: table.rows, joined: table.joined, heads: table.heads.size < table.rows.length ? table.heads : undefined, labels: table.rows.length > 1 && table.first >= table.rows.length * 0.6 }, ...table.inner] : table.inner;
          const small = table.rows.length < 2 || table.rows[0].length < 2;
          if (!outer) blocks.push(...done);
          else if (small && !table.inner.length) outer.text.push(...table.rows.map((r) => r.join(" ")));
          // A table inside a table (two lists side by side) is read on its own.
          else tables[tables.length - 1].inner.push(...done);
        }
        break;
      case "w:tr":
        if (!table) break;
        if (!close) [table.row, table.shift, table.after, table.head] = [[], 0, 0, false];
        else {
          const above = table.rows[table.rows.length - 1];
          const row: string[] = Array(table.shift).fill("");
          const joined = new Set<number>();
          const many = manyInOne(table.row);
          for (const c of table.row) {
            // Merged cells are repeated, so that the columns stay aligned.
            const v = c.below ? above?.[row.length] ?? "" : c.text.join(many ? " / " : " ").replace(/\s+/g, " ").trim();
            for (let i = 0; i < c.span; i++) {
              if (i) joined.add(row.length);
              row.push(v);
            }
          }
          for (let i = 0; i < table.after; i++) row.push("");
          const split = peopleInOne(table.row);
          if (split) {
            // Several persons in one line, each on its own line inside the cells.
            for (let k = 0; k < split; k++) table.rows.push(table.row.flatMap((c) => { const l = linesOf(c); return Array<string>(c.span).fill(l.length === split ? l[k] : l.join(" ")); }));
          } else if (row.some(Boolean)) {
            const i = table.rows.push(row) - 1;
            if (joined.size) table.joined.set(i, joined);
            if (table.head) table.heads.add(i);
            const full = table.row.filter((c) => c.text.length);
            if (full.length > 1) {
              table.bold.set(i, full.every((c) => c.bold));
              if (full[0] === table.row[0] && full[0].bold && !full.slice(1).every((c) => c.bold)) table.first++;
            }
          }
        }
        break;
      case "w:tc":
        if (!table) break;
        if (!close) table.row.push((table.cell = { text: [], span: 1, below: false, bold: false }));
        else table.cell = null;
        break;
      case "w:b":
        if (table?.cell && !close && !/w:val="(0|false|off)"/.test(attrs)) table.cell.bold = true;
        break;
      case "w:tblHeader":
        if (table && !/w:val="(0|false|off)"/.test(attrs)) table.head = true;
        break;
      case "w:gridBefore":
      case "w:gridAfter":
        if (table) table[tag === "w:gridBefore" ? "shift" : "after"] = Math.min(60, Number(/w:val="(\d+)"/.exec(attrs)?.[1] ?? 0));
        break;
      case "w:gridSpan":
        if (table?.cell) table.cell.span = Math.min(60, Math.max(1, Number(/w:val="(\d+)"/.exec(attrs)?.[1] ?? 1)));
        break;
      case "w:vMerge":
        if (table?.cell) table.cell.below = !/w:val="restart"/.test(attrs);
        break;
    }
  }
  const above: string[][] = [];
  for (const name of Object.keys(zip.files).filter((n) => /^word\/header\d*\.xml$/.test(n)).slice(0, 12))
    for (const line of (await zip.file(name)!.async("string")).slice(0, 1_000_000).matchAll(/<w:tr[\s>][\s\S]*?<\/w:tr>/g)) {
      const cells = [...line[0].matchAll(/<w:tc[\s>][\s\S]*?<\/w:tc>/g)].map((c) => plain([...c[0].matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((x) => x[1]).join("")).trim());
      if (cells.length >= 3 && cells.every((c) => c && c.length < 60)) above.push(cells);
    }
  return { blocks, images, size: xml.length, above };
}

const row = (r: string[]) => r.map((c) => c.replace(/\|/g, "/")).join(" | ");
/** Paragraphs, and each line of a table on one line: "a | b | c". */
export const wordPlain = (w: WordText) => w.blocks.map((b) => ("text" in b ? b.text : b.rows.map(row).join("\n"))).join("\n\n");
/** The same as Markdown (tables, no other formatting), for files too long for a full conversion. */
export const wordMarkdown = (w: WordText, maxRows = Infinity) =>
  w.blocks.map((b) => ("text" in b ? b.text : [`| ${row(b.rows[0])} |`, `|${" --- |".repeat(b.rows[0].length)}`, ...b.rows.slice(1, maxRows).map((r) => `| ${row(r)} |`), ...(b.rows.length > maxRows ? [`\n(… ${b.rows.length - maxRows} more lines in the file)`] : [])].join("\n"))).join("\n\n");
/** A full conversion of such a file would take all the memory. */
export const isLong = (w: WordText) => w.size > 6_000_000 || w.images.length > 400;
