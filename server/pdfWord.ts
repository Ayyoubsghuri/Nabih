/** A PDF read by Docling → a Word file that looks like it: same pages, sizes, colours, tables with merged cells and pictures. */
import fs from "fs";
import {
  AlignmentType, BorderStyle, ColumnBreak, Document, HeightRule, LineRuleType, HeadingLevel, ImageRun, Packer, PageOrientation, Paragraph, SectionType, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, VerticalMergeType, WidthType,
} from "docx";
import { doclingPages, type PdfBlock, type PdfPage } from "./docling.ts";

const AR = /[\u0600-\u06FF]/;
/** The green of the house. */
export const GREEN = "3F6B5E";
export const TOTAL = /^\s*(?:total|sous[- ]total|ensemble|somme|sum|المجموع|مجموع|الإجمالي|الاجمالي|اجمالي)/i;
/** Some PDF files hold the drawn shapes of the Arabic letters: written as ordinary letters, Word can search and correct them. */
const letters = (s: string) => s.replace(/[\uFB50-\uFDFF\uFE70-\uFEFC]+/g, (x) => x.normalize("NFKC"));
const TW = 20; // 1 point = 20 twips
export const arabic = (s: string) => (s.match(/[\u0600-\u06FF]/g)?.length ?? 0) * 2 > (s.match(/\p{L}/gu)?.length ?? 0);

/** The usual size of the text of the file. */
export function usual(pages: PdfPage[]) {
  const n = new Map<number, number>();
  for (const b of pages.flatMap((p) => p.blocks)) if (b.type === "text" && b.size) n.set(b.size, (n.get(b.size) ?? 0) + (b.text?.length ?? 0));
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 11;
}

/** A table with its joined cells. neat: in the green of the house, numbers in columns, total in bold; otherwise as in the PDF. */
export function wordTable(b: PdfBlock, width: number, base: number, neat = false, middle = false): Table {
  const rows = b.rows!, cols = rows[0].length;
  const rtl = arabic(rows.flat().join(" "));
  const span = new Map((b.joined ?? []).map(([r, c, h, w]) => [`${r},${c}`, [h, w]]));
  const covered = new Map<string, boolean>(); // true: under a cell that goes down
  for (const [r, c, h, w] of b.joined ?? []) for (let i = r; i < r + h; i++) for (let k = c; k < c + w; k++) if (i !== r || k !== c) covered.set(`${i},${k}`, k === c);
  // A column has the place its longest text asks for.
  const need = Array.from({ length: cols }, (_, c) => Math.max(neat ? 9 : 4, Math.min(40, ...[Math.max(...rows.map((r, i) => (span.get(`${i},${c}`)?.[1] ?? 1) > 1 || covered.has(`${i},${c}`) ? 0 : r[c].length))])));
  const real = b.cols?.length === cols ? b.cols : need;
  const sum = real.reduce((a, n) => a + n, 0);
  const w = real.map((n) => Math.round((width * TW * n) / sum));
  const size = Math.round(Math.max(6.5, Math.min(14, b.size ?? base * 0.9)) * 2);
  const heads = new Set(b.heads ?? []);
  const edge = { style: BorderStyle.SINGLE, size: 4, color: neat ? "C9D6D0" : "8A8A8A" };
  const number = (t: string) => !AR.test(t) && /^(?:≈ ?)?[-+−(]?\d[\d\s.,]*\s?(?:%|DHS?|MDH|KDH|MAD|km²|ha)?\)?$/i.test(t.trim());
  const total = (r: string[]) => neat && TOTAL.test(r.find((x) => x.trim()) ?? "");
  return new Table({
    layout: TableLayoutType.FIXED,
    alignment: middle ? AlignmentType.CENTER : undefined,
    width: { size: w.reduce((a, n) => a + n, 0), type: WidthType.DXA },
    columnWidths: w,
    visuallyRightToLeft: rtl,
    borders: { top: edge, bottom: edge, left: edge, right: edge, insideHorizontal: edge, insideVertical: edge },
    rows: rows.map((r, i) => new TableRow({
      tableHeader: heads.has(i) && [...heads].every((h) => h < heads.size),
      cantSplit: true,
      height: b.box ? { value: Math.round(Math.min(60, ((b.box[3] - b.box[1]) / rows.length) * 0.94) * TW), rule: HeightRule.ATLEAST } : undefined,
      children: r.flatMap((t, c) => {
        const under = covered.get(`${i},${c}`);
        if (under === false) return [];
        const top = under ? [...span].find(([k, [h]]) => { const [r0, c0] = k.split(",").map(Number); return c0 === c && i > r0 && i < r0 + h; })! : [`${i},${c}`, span.get(`${i},${c}`) ?? [1, 1]] as [string, number[]];
        const [h, wide] = top[1];
        const ar = arabic(t);
        return [new TableCell({
          columnSpan: wide > 1 ? wide : undefined,
          verticalMerge: under ? VerticalMergeType.CONTINUE : h > 1 ? VerticalMergeType.RESTART : undefined,
          verticalAlign: "center",
          width: { size: w.slice(c, c + wide).reduce((a, n) => a + n, 0), type: WidthType.DXA },
          margins: { left: 80, right: 80, top: 30, bottom: 30 },
          shading: heads.has(i) ? { type: ShadingType.CLEAR, fill: neat ? GREEN : "E8EDF3", color: "auto" } : total(r) ? { type: ShadingType.CLEAR, fill: "DCE7E1", color: "auto" } : undefined,
          children: [new Paragraph({
            bidirectional: ar,
            alignment: wide > 1 || heads.has(i) ? AlignmentType.CENTER : neat && number(t) ? (rtl ? AlignmentType.LEFT : AlignmentType.RIGHT) : !AR.test(t) && /^[-+]?[\d\s.,%/]+$/.test(t) ? AlignmentType.CENTER : AlignmentType.START,
            children: [new TextRun({ text: under ? "" : t, size, bold: heads.has(i) || total(r), color: neat && heads.has(i) ? "FFFFFF" : undefined, rightToLeft: ar, font: b.serif && !ar ? "Times New Roman" : "Arial" })],
          })],
        })];
      }),
    })),
  });
}

/** Every page: as Docling read it, or its text and tables by the quick reader. No page is left out. */
export async function allPages(p: string): Promise<PdfPage[]> {
  const read = doclingPages(p);
  const { pdfInfo, pdfBlocks } = await import("./pdfText.ts");
  const missing = (await pdfInfo({ path: p }).catch(() => [])).map((_, i) => i + 1).filter((n) => !read.has(n));
  const out = [...read.values()];
  if (missing.length) {
    const size: [number, number] = out[0]?.size ?? [595, 842];
    const pages = new Map<number, PdfPage>(missing.map((n) => [n, { page: n, size, scan: false, blocks: [] }]));
    for (const b of (await pdfBlocks(p, missing)).blocks) {
      const pg = pages.get(Number(/\d+/.exec(b.at ?? "")?.[0]));
      if (!pg) continue;
      if ("rows" in b) {
        const wide = Math.max(...b.rows.map((r) => r.length)), rows = b.rows.map((r) => Array.from({ length: wide }, (_, i) => letters(String(r[i] ?? ""))));
        // A list with many columns needs a page that lies down.
        if (wide > 8 && size[0] < size[1]) pg.size = [size[1], size[0]];
        pg.blocks.push({ type: "table", box: null, rows, heads: rows.length > 1 && !rows[0].some((c) => /^\s*\d+([/.-]\d+)*\s*$/.test(c)) ? [0] : [] });
      } else if (b.text.trim()) pg.blocks.push({ type: b.kind === "title" || b.kind === "heading" || b.kind === "list" ? b.kind : "text", box: null, text: letters(b.text) });
    }
    // A page without any text is a scan or a picture: it is not hidden.
    if ([...pages.values()].every((g) => !g.blocks.length) && !out.length) return [];
    out.push(...pages.values());
  }
  return out.sort((a, b) => a.page - b.page);
}

/** Only the tables, in the green of the house, each under its number; a table cut by pages is one table whose names come back on each page. */
export async function tablesToWord(tables: string[][][], title: string): Promise<Buffer> {
  const all = tables.map((t) => {
    const wide = Math.max(...t.map((r) => r.length));
    return t.map((r) => Array.from({ length: wide }, (_, i) => letters(String(r[i] ?? "")).trim()));
  });
  const lying = all.some((t) => t[0].length > 8), rtl = arabic(all.map((t) => t.slice(0, 20).flat().join(" ")).join(" "));
  const width = (lying ? 842 : 595) - 72;
  const say = (text: string, big: boolean) => new Paragraph({ heading: big ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2, bidirectional: rtl, keepNext: true, spacing: { before: big ? 0 : 280, after: 120 }, children: [new TextRun({ text, bold: true, size: big ? 32 : 24, color: GREEN, rightToLeft: rtl, font: "Arial" })] });
  const children = [say(title, true), ...all.flatMap((rows, i) => [
    ...(all.length > 1 ? [say(`${rtl ? "الجدول" : "Tableau"} ${i + 1}`, false)] : []),
    wordTable({ type: "table", box: null, rows, size: rows[0].length > 10 ? 7.5 : rows[0].length > 6 ? 9 : 10, heads: rows.length > 1 && !rows[0].some((c) => /^\s*\d+([/.-]\d+)*\s*$/.test(c)) ? [0] : [] }, width, 11, true),
  ])];
  const [w, h] = [595 * TW, 842 * TW], m = 36 * TW;
  return Packer.toBuffer(new Document({ creator: "Nabih", styles: { default: { document: { run: { font: "Arial" } } } }, sections: [{ properties: { page: { size: { width: w, height: h, orientation: lying ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: m, bottom: m, left: m, right: m } } }, children: [...children, new Paragraph({ children: [] })] }] }));
}

export async function pdfToWord(pages: PdfPage[]): Promise<{ data: Buffer; pages: number; tables: number; pictures: number } | null> {
  if (!pages.length) return null;
  const base = usual(pages);
  let tables = 0, pictures = 0;

  const line = (b: PdfBlock, pg: PdfPage, left: number, right: number, before: number, inColumn = false) => {
    const text = b.mark ? `${b.mark} ${b.text}` : b.text ?? "";
    const rtl = arabic(text);
    const title = b.type === "title" || b.type === "heading";
    // On a scan the sizes are measured: nearly the usual one is the usual one.
    const near = pg.scan && b.size && Math.abs(b.size / base - 1) < 0.2 ? base : b.size;
    const size = Math.max(6, Math.min(60, near ?? (title ? base * 1.35 : b.type === "caption" ? base * 0.9 : base)));
    // In the middle of the page: as far from the left as from the right, and not the whole width.
    const [l, , r] = b.box ?? [left, 0, right];
    const gaps = [l - left, right - r];
    const middle = !inColumn && b.box && Math.min(...gaps) > 18 && Math.abs(gaps[0] - gaps[1]) < 14;
    const indent = middle || inColumn || !b.box ? 0 : Math.max(0, rtl ? gaps[1] : gaps[0]);
    const alone = title ? (size >= base * 1.5 ? HeadingLevel.HEADING_1 : HeadingLevel.HEADING_2) : undefined;
    return new Paragraph({
      heading: alone,
      bidirectional: rtl,
      // In a right-to-left paragraph the start is at the right.
      alignment: middle ? AlignmentType.CENTER : AlignmentType.START,
      bullet: b.type === "list" && !b.mark && !/^\d+[.)-]/.test(text) ? { level: 0 } : undefined,
      indent: indent > 24 && b.type !== "list" && indent < (right - left) * 0.7 ? { start: Math.round(indent * TW) } : undefined,
      spacing: { before: Math.round(Math.min(before, 60) * TW), after: inColumn ? 20 : 40, line: inColumn ? 228 : 245, lineRule: LineRuleType.AUTO },
      keepNext: title,
      children: [new TextRun({ text, size: Math.round(size * 2), bold: b.bold ?? title, color: b.color ?? "000000", rightToLeft: rtl, font: b.serif && !rtl ? "Times New Roman" : "Arial" })],
    });
  };

  const table = (b: PdfBlock, width: number) => (tables++, wordTable(b, width, base));

  const sections = pages.flatMap((pg) => {
    const body = pg.blocks.filter((b) => b.box);
    const left = Math.max(28, Math.min(72, ...body.map((b) => b.box![0])));
    const right = pg.size[0] - left;
    const top = Math.max(24, Math.min(72, ...body.map((b) => b.box![1])));
    let y = top;
    // Text in two columns, read from the left one to the right one.
    const mid = pg.size[0] / 2;
    const side = (b: PdfBlock) => (!b.box || b.rows || arabic(b.text ?? "") ? "" : b.box[2] < mid + 12 && b.box[2] - b.box[0] > pg.size[0] * 0.2 ? "l" : b.box[0] > mid - 12 && b.box[2] - b.box[0] > pg.size[0] * 0.2 ? "r" : b.box[2] < mid ? "l?" : b.box[0] > mid ? "r?" : "");
    const parts: Array<{ blocks: PdfBlock[]; two: boolean }> = [];
    for (let i = 0; i < pg.blocks.length; ) {
      let j = i;
      while (j < pg.blocks.length && side(pg.blocks[j])) j++;
      const sides = pg.blocks.slice(i, j).map(side);
      const two = sides.includes("l") && sides.includes("r");
      if (!two) j = i + 1;
      const last = parts[parts.length - 1];
      if (!two && last && !last.two) last.blocks.push(pg.blocks[i]);
      else {
        const run = pg.blocks.slice(i, j);
        parts.push({ blocks: two ? [...run.filter((b) => side(b).startsWith("l")), ...run.filter((b) => !side(b).startsWith("l"))] : run, two });
      }
      i = j;
    }
    if (!parts.length) parts.push({ blocks: [], two: false });
    return parts.map((part, nth) => {
    const children: Array<Paragraph | Table> = [];
    let right2 = false;
    if (part.two) y = Math.min(...part.blocks.map((b) => b.box![1]));
    for (const b of part.blocks) {
      if (part.two && !right2 && side(b).startsWith("r")) {
        right2 = true;
        y = b.box![1];
        children.push(new Paragraph({ spacing: { before: 0, after: 0, line: 20 }, children: [new ColumnBreak()] }));
      }
      // The space of the PDF above it; none when it is in another column.
      const gap = b.box && b.box[1] > y ? b.box[1] - y : 4;
      if (b.rows) {
        children.push(new Paragraph({ spacing: { before: Math.round(Math.min(gap, 30) * TW * 0.5), after: 0, line: 120 }, children: [] }), table(b, Math.max(160, Math.min(right - left, b.box ? Math.max(b.box[2] - b.box[0], (right - left) * 0.5) : right - left))));
      } else if (b.type === "picture") {
        if (!b.file || !fs.existsSync(b.file)) continue;
        pictures++;
        const w = Math.min(right - left, b.box ? b.box[2] - b.box[0] : 300);
        const center = b.box ? Math.abs(b.box[0] + b.box[2] - pg.size[0]) < 40 : true;
        const h = (w * b.height!) / b.width!;
        const k = Math.min(1, (pg.size[1] - 2 * top) / h) * (96 / 72);
        children.push(new Paragraph({
          spacing: { before: Math.round(Math.min(gap, 30) * TW * 0.6), after: 60 },
          alignment: center ? AlignmentType.CENTER : b.box![0] > pg.size[0] / 2 ? AlignmentType.RIGHT : AlignmentType.LEFT,
          children: [new ImageRun({ type: "png", data: fs.readFileSync(b.file), transformation: { width: Math.round(w * k), height: Math.round(h * k) } })],
        }));
      } else if (b.text) children.push(line(b, pg, left, right, gap * 0.55, part.two));
      if (b.box) y = b.box[3];
    }
    const wide = pg.size[0] > pg.size[1];
    // docx turns the two sizes itself when the page lies down.
    const [w, h] = (wide ? [pg.size[1], pg.size[0]] : pg.size).map((v) => Math.round(v * TW));
    const m = Math.round(left * TW), t = Math.round(Math.min(top, 60) * TW);
    return {
      properties: { type: nth ? SectionType.CONTINUOUS : SectionType.NEXT_PAGE, column: part.two ? { count: 2, space: 480 } : undefined, page: { size: { width: w, height: h, orientation: wide ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { left: m, right: m, top: t, bottom: Math.min(t, 720) } } },
      children: children.length ? children : [new Paragraph({ children: [] })],
    };
    });
  });
  const doc = new Document({ creator: "Nabih", styles: { default: { document: { run: { font: "Arial" } } } }, sections });
  return { data: await Packer.toBuffer(doc), pages: pages.length, tables, pictures };
}
