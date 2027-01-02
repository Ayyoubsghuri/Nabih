/**
 * A PDF understood, then written again as a good Word file (not copied line by line):
 * titles that Word knows, paragraphs put together again, clean tables with their totals checked,
 * charts as real Word charts with their data.
 * Nothing is invented: what was only measured is marked and stays beside its original picture; what is not understood is the picture itself.
 */
import fs from "node:fs";
import {
  AlignmentType, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun, Packer, PageNumber, PageOrientation, Paragraph, SectionType, Table, TableCell, TableLayoutType, TableRow, TextRun, WidthType,
} from "docx";
import JSZip from "jszip";
import { doclingPages, type PdfBlock, type PdfChart, type PdfPage } from "./docling.ts";
import { SAY, type Lang, num } from "./pdfFigures.ts";
import { GREEN, TOTAL, arabic, usual, wordTable } from "./pdfWord.ts";
import { svgToPng } from "./render.ts";

const RAMP = ["5C8276", "DD8A2E", "7D5FBD", "93992A", "BF4F74", "4472BD", "8A6B4F", "5E5E5E"];
const CAPTION = /^\s*(?:fig(?:ure|\.)?|tableau|tab\.|table|carte|map|graph(?:ique|e)?|chart|sch[ée]ma|photo|الشكل|شكل|الجدول|جدول|الخريطة|خريطة|خارطة|مبيان|المبيان|رسم|الرسم|صورة)\s*(?:n°|رقم)?\s*[\d٠-٩IVX]/i;
const W = 640; // width of the text, in pixels of 1/96 inch
const show = (v: number, about = false) => `${about ? "≈ " : ""}${v.toLocaleString("en-US", { maximumFractionDigits: 2 }).replace(/,/g, "\u202f")}`;
const xml = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (x) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[x]!);

export interface Understood { data: Buffer; pages: number; tables: number; charts: number; measured: number; pictures: number; described: number; notes: string[] }

// ------------------------------------------------------------------ the charts
/** The chart as a picture, for the programs that do not draw the charts of Word. */
export function chartSvg(c: PdfChart): string {
  const w = 1280, h = 640, rtl = arabic(c.labels.join(" ")), top = c.series.length > 1 ? 70 : 34;
  const t = (x: number, y: number, s: string, more = "") => `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${more}>${xml(s)}</text>`;
  let g = "";
  const color = (i: number) => `#${RAMP[i % RAMP.length]}`;
  if (c.type === "pie") {
    const v = c.series[0].values, sum = v.reduce((a, x) => a + x, 0) || 1;
    let a = -Math.PI / 2;
    v.forEach((x, i) => {
      const b = a + (x / sum) * 2 * Math.PI, p = (q: number, r: number) => `${(420 + r * Math.cos(q)).toFixed(1)},${(320 + r * Math.sin(q)).toFixed(1)}`;
      g += x === sum ? `<circle cx="420" cy="320" r="260" fill="${color(i)}"/>` : `<path d="M${p(a, 0)} L${p(a, 260)} A260,260 0 ${b - a > Math.PI ? 1 : 0} 1 ${p(b, 260)} Z" fill="${color(i)}" stroke="#fff" stroke-width="4"/>`;
      if (x / sum > 0.05) g += t(420 + 170 * Math.cos((a + b) / 2), 330 + 170 * Math.sin((a + b) / 2), c.percent ? `${show(x)} %` : show(x), 'text-anchor="middle" fill="#fff" font-weight="700" font-size="30"');
      const y = 320 - v.length * 27 + i * 54;
      g += `<rect x="780" y="${y}" width="28" height="28" rx="6" fill="${color(i)}"/>${t(824, y + 24, `${c.labels[i]} (${show(x)}${c.percent ? " %" : ""})`, 'font-size="28"')}`;
      a = b;
    });
  } else {
    const pc = c.percent ? " %" : "", n = c.labels.length, k = c.series.length, across = c.type === "bar" && (c.horizontal || c.labels.some((l) => l.length > 16) || n > 12);
    const sums = c.stacked ? c.labels.map((_, i) => c.series.reduce((a, s) => a + s.values[i], 0)) : c.series.flatMap((s) => s.values);
    const hi = Math.max(0, ...sums), lo = Math.min(0, ...(c.stacked ? [0] : sums)), span = hi - lo || 1;
    if (k > 1) { let x = 60; c.series.forEach((s, i) => { g += `<rect x="${x}" y="16" width="26" height="26" rx="6" fill="${color(i)}"/>${t(x + 36, 38, s.name, 'font-size="26"')}`; x += 80 + s.name.length * 15; }); }
    const many = n * k > 16;
    if (across) {
      const left = Math.min(420, 40 + Math.max(...c.labels.map((l) => l.length)) * 13), row = (h - top - 20) / n;
      c.labels.forEach((l, i) => {
        g += t(left - 14, top + row * (i + 0.5) + 8, l, `text-anchor="${rtl ? "start" : "end"}" font-size="${Math.min(26, row * 0.6)}"`);
        let at = left;
        c.series.forEach((s, j) => {
          const len = ((s.values[i] - lo) / span) * (w - left - 170), bh = c.stacked ? row * 0.7 : (row * 0.76) / k, y = top + row * i + row * 0.12 + (c.stacked ? 0 : j * bh);
          g += `<rect x="${at.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(1, len).toFixed(1)}" height="${(bh - 2).toFixed(1)}" rx="3" fill="${color(j)}"/>`;
          if (!c.stacked) g += t(at + len + 10, y + bh / 2 + 8, show(s.values[i], !c.exact) + pc, `font-size="${Math.min(24, bh)}"`);
          else at += len;
        });
      });
    } else {
      const base = h - 70, room = base - top - 40, slot = (w - 80) / n, Y = (v: number) => base - ((v - lo) / span) * room;
      for (let i = 0; i <= 4; i++) g += `<line x1="40" x2="${w - 40}" y1="${(base - (room * i) / 4).toFixed(1)}" y2="${(base - (room * i) / 4).toFixed(1)}" stroke="#E3EAE6"/>`;
      // An Arabic bar chart begins at the right.
      const X = (i: number) => 40 + slot * (rtl && c.type === "bar" ? n - 1 - i : i);
      c.labels.forEach((l, i) => (g += t(X(i) + slot * 0.5, h - 28, l, `text-anchor="middle" font-size="${Math.min(26, (slot / Math.max(4, l.length)) * 1.8).toFixed(1)}"`)));
      if (c.type === "line") c.series.forEach((s, j) => {
        const p = s.values.map((v, i) => [40 + slot * (i + 0.5), Y(v)]);
        g += `<polyline fill="none" stroke="${color(j)}" stroke-width="5" points="${p.map((q) => q.map((v) => v.toFixed(1)).join(",")).join(" ")}"/>${p.map((q) => `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="8" fill="${color(j)}" stroke="#fff" stroke-width="3"/>`).join("")}`;
        if (!many) s.values.forEach((v, i) => (g += t(p[i][0], p[i][1] - 18, show(v, !c.exact) + pc, 'text-anchor="middle" font-size="24"')));
      });
      else c.labels.forEach((_, i) => {
        let up = 0;
        c.series.forEach((s, j) => {
          const bw = c.stacked ? slot * 0.6 : (slot * 0.72) / k, x = X(i) + (c.stacked ? slot * 0.2 : slot * 0.14 + j * bw), v = s.values[i], y0 = Y(c.stacked ? up : Math.max(0, lo)), y1 = Y(c.stacked ? up + v : v);
          up += v;
          g += `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${(bw - 3).toFixed(1)}" height="${Math.max(1, Math.abs(y0 - y1) - (c.stacked ? 2 : 0)).toFixed(1)}" rx="4" fill="${color(j)}"/>`;
          if (!many && !c.stacked) g += t(x + bw / 2, Math.min(y0, y1) - 10, show(v, !c.exact) + pc, `text-anchor="middle" font-size="${Math.min(24, bw * 0.42).toFixed(1)}"`);
        });
      });
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Arial, sans-serif" fill="#333"><rect width="${w}" height="${h}" fill="#fff"/>${g}</svg>`;
}

/** The charts as Word keeps them (drawing + its Excel sheet), made by the library that makes those of PowerPoint. */
async function nativeCharts(charts: PdfChart[]): Promise<Array<{ xml: string; book: Buffer }>> {
  if (!charts.length) return [];
  const { default: Pptx } = (await import("pptxgenjs")) as any;
  const pres = new (Pptx.default ?? Pptx)();
  for (const c of charts) {
    const rtl = arabic(c.labels.join(" ")), pie = c.type === "pie", line = c.type === "line", n = c.labels.length;
    const across = c.type === "bar" && (c.horizontal || c.labels.some((l) => l.length > 16) || n > 12);
    const labels = across ? [...c.labels].reverse() : c.labels, whole = c.series.every((s) => s.values.every(Number.isInteger));
    pres.addSlide().addChart(pie ? pres.charts.PIE : line ? pres.charts.LINE : pres.charts.BAR, c.series.map((s) => ({ name: s.name || c.title || " ", labels, values: across ? [...s.values].reverse() : s.values })), {
      x: 0, y: 0, w: 6.6, h: 3.4, chartColors: pie ? RAMP.slice(0, Math.max(n, 1)) : RAMP.slice(0, c.series.length), barDir: across ? "bar" : "col", barGrouping: c.stacked ? "stacked" : "clustered", barGapWidthPct: 45,
      showLegend: pie || c.series.length > 1, legendPos: "b", legendFontSize: 10, legendColor: "333333", showTitle: false, lineSize: 2.5, lineDataSymbolSize: 7,
      showValue: pie || (n * c.series.length <= 16 && !(c.stacked && n > 8)), showPercent: false, dataLabelColor: pie || c.stacked ? "FFFFFF" : "333333", dataLabelFontSize: 10, dataLabelFormatCode: c.percent ? (whole ? '0" %"' : '0.0" %"') : whole ? "#,##0" : "#,##0.0#",
      ...(pie ? { dataLabelPosition: "ctr", dataBorder: { pt: 1.5, color: "FFFFFF" } } : { dataLabelPosition: c.stacked ? "ctr" : line ? "t" : "outEnd" }),
      catAxisLabelFontSize: 10, catAxisLabelColor: "333333", valAxisLabelFontSize: 9, valAxisLabelColor: "6B7570", valGridLine: { color: "E3EAE6", size: 0.75 }, catGridLine: { style: "none" }, valAxisLineShow: false, valAxisLabelFormatCode: whole ? "#,##0" : "#,##0.##",
      ...(rtl && !across && !pie && !line ? { catAxisOrientation: "maxMin" } : {}),
    });
  }
  const zip = await JSZip.loadAsync(await pres.write({ outputType: "nodebuffer" }));
  // In the order of the slides: chart1.xml is not always the first one.
  return Promise.all(charts.map(async (_, i) => {
    const rels = await zip.file(`ppt/slides/_rels/slide${i + 1}.xml.rels`)!.async("string"), file = /charts\/(chart\d+\.xml)/.exec(rels)![1];
    const own = await zip.file(`ppt/charts/_rels/${file}.rels`)!.async("string"), book = /embeddings\/([^"]+\.xlsx)/.exec(own)![1];
    return { xml: await zip.file(`ppt/charts/${file}`)!.async("string"), book: await zip.file(`ppt/embeddings/${book}`)!.async("nodebuffer") };
  }));
}

/** Puts the real charts in the place of their pictures; the picture stays inside for the programs that cannot draw them. */
async function withCharts(docx: Buffer, charts: PdfChart[]): Promise<Buffer> {
  const made = await nativeCharts(charts);
  if (!made.length) return docx;
  const zip = await JSZip.loadAsync(docx);
  let doc = await zip.file("word/document.xml")!.async("string"), rels = await zip.file("word/_rels/document.xml.rels")!.async("string"), types = await zip.file("[Content_Types].xml")!.async("string");
  const C = "http://schemas.openxmlformats.org/drawingml/2006/chart", R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  for (const [i, m] of made.entries()) {
    const n = i + 1, id = `rIdChart${n}`;
    let done = false;
    doc = doc.replace(/<w:drawing>(?:(?!<\/w:drawing>)[\s\S])*<\/w:drawing>/g, (d) => {
      if (done || !d.includes(`name="nabih-chart-${n}"`)) return d;
      done = true;
      const [, cx, cy] = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(d)!;
      return `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:wp14="http://schemas.microsoft.com/office/word/2010/wordprocessingDrawing" Requires="wp14"><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="${9000 + n}" name="Chart ${n}" descr="${xml(charts[i].title || charts[i].labels.join(", "))}"/><wp:cNvGraphicFramePr/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="${C}"><c:chart xmlns:c="${C}" xmlns:r="${R}" r:id="${id}"/></a:graphicData></a:graphic></wp:inline></w:drawing></mc:Choice><mc:Fallback>${d}</mc:Fallback></mc:AlternateContent>`;
    });
    if (!done) continue;
    zip.file(`word/charts/chart${n}.xml`, m.xml);
    zip.file(`word/embeddings/chart${n}.xlsx`, m.book);
    const rid = /<c:externalData r:id="([^"]+)"/.exec(m.xml)?.[1] ?? "rId1";
    zip.file(`word/charts/_rels/chart${n}.xml.rels`, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="${rid}" Type="${R}/package" Target="../embeddings/chart${n}.xlsx"/></Relationships>`);
    rels = rels.replace("</Relationships>", `<Relationship Id="${id}" Type="${R}/chart" Target="charts/chart${n}.xml"/></Relationships>`);
    types = types.replace("</Types>", `<Override PartName="/word/charts/chart${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/></Types>`);
  }
  if (!/Extension="xlsx"/.test(types)) types = types.replace(/(<Types[^>]*>)/, '$1<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>');
  zip.file("word/document.xml", doc);
  zip.file("word/_rels/document.xml.rels", rels);
  zip.file("[Content_Types].xml", types);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// ------------------------------------------------------------------ the tables
/** The totals written in the table against the sum of its rows. Only what is wrong is told. */
export function wrongTotals(rows: string[][], heads: number[] = [0]): Array<{ col: string; written: number; sum: number }> {
  const out: Array<{ col: string; written: number; sum: number }> = [], first = heads.length ? Math.max(...heads) + 1 : 0;
  const cols = rows[0]?.length ?? 0;
  for (let c = 1; c < cols; c++) {
    const name = heads.map((h) => rows[h]?.[c]).filter(Boolean).join(" ");
    // A mean, a rate or a year is not added up.
    if (/%|٪|taux|moyen|densit|rate|average|ratio|ann[ée]e|year|نسبة|معدل|كثافة|سنة|متوسط/i.test(name)) continue;
    let part = 0, all = 0, n = 0, seen = 0;
    const checks: Array<{ written: number; sums: number[] }> = [];
    for (const r of rows.slice(first)) {
      const v = num(r[c] ?? "");
      if (TOTAL.test(r.find((x) => x.trim()) ?? "")) {
        if (v !== null && n > 1) checks.push({ written: v, sums: [part, all, seen] });
        if (v !== null) (seen += v), (part = 0);
      } else if (v !== null) (part += v), (all += v), n++;
      else if ((r[c] ?? "").trim() && !/^[-–—/.]+$/.test(r[c].trim())) { checks.length = 0; n = -1e9; }
    }
    for (const k of checks) if (!k.sums.some((s) => Math.abs(s - k.written) <= Math.max(0.011, Math.abs(k.written) * 0.0005))) out.push({ col: name || `${c + 1}`, written: k.written, sum: Math.round(k.sums[1] * 100) / 100 });
  }
  return out;
}

/** A table cut by the end of a page is one table. */
function joined(blocks: Array<PdfBlock & { page: number }>): Array<PdfBlock & { page: number; end: number }> {
  const out: Array<PdfBlock & { page: number; end: number }> = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.rows && last?.rows && b.page === last.end + 1 && b.rows[0].length === last.rows[0].length) {
      const same = b.rows[0].join("|") === last.rows[0].join("|"), h = last.heads?.length ? Math.max(...last.heads) + 1 : 1;
      const values = (r: string[]) => r.filter((x) => num(x) !== null).length;
      // The first line of the second part is a line of data, not other titles.
      if (same || values(b.rows[0]) > values(last.rows[0]) || !b.heads?.length) {
        const skip = same ? h : 0, at = last.rows.length;
        last.joined = [...(last.joined ?? []), ...(b.joined ?? []).filter(([r]) => r >= skip).map(([r, c, x, y]) => [r - skip + at, c, x, y] as [number, number, number, number])];
        last.rows = [...last.rows, ...b.rows.slice(skip)];
        last.end = b.page;
        last.box = null;
        continue;
      }
    }
    out.push({ ...b, end: b.page });
  }
  return out;
}

// ------------------------------------------------------------------ the text
const DEPTH = /^\s*(?:(\d{1,2}(?:\.\d{1,2})*)[.)\s-]|([IVX]{1,4})[.)-]|([A-Z])[.)-]\s)/;

/** Paragraphs cut by the end of a page or of a column are put together again. */
function flowing(blocks: Array<PdfBlock & { page: number }>): Array<PdfBlock & { page: number }> {
  const out: Array<PdfBlock & { page: number }> = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.type === "text" && last?.type === "text" && last.text && b.text && !CAPTION.test(b.text) && !CAPTION.test(last.text) && last.text.length > 60 && !/[.!?:;؟。…»")\]]\s*$/.test(last.text)
      && (/^\s*[\p{Ll}(«]/u.test(b.text) || (arabic(last.text) && arabic(b.text) && b.page !== last.page))) {
      last.text = last.text.replace(/(\p{L})-$/u, "$1").concat(/\p{L}-$/u.test(last.text) ? "" : " ", b.text);
      continue;
    }
    out.push({ ...b });
  }
  return out;
}

export const understands = (pages: PdfPage[]) => pages.some((p) => p.blocks.some((b) => b.chart));

export async function smartWord(p: string): Promise<Understood | null> {
  const pages = [...doclingPages(p).values()].sort((a, b) => a.page - b.page);
  if (!pages.length) return null;
  const all = pages.flatMap((pg) => pg.blocks.map((b) => ({ ...b, page: pg.page })));
  const texts = all.map((b) => b.text ?? b.rows?.flat().join(" ") ?? "").join(" ");
  const rtl = arabic(texts), lang: Lang = rtl ? "ar" : /\b(les?|des|du|une?|est|pour|dans|sur|par)\b/i.test(texts) ? "fr" : "en", T = SAY[lang];
  const base = usual(pages), size = Math.round(Math.max(10, Math.min(12, base)) * 2);
  const count = { tables: 0, charts: 0, measured: 0, pictures: 0, described: 0 }, notes: string[] = [], kept: string[] = [], charts: PdfChart[] = [];

  // The header repeated on the pages is the header of the Word file; page numbers are written again by Word.
  const heads = all.filter((b) => b.type === "header" && b.text && !/^[\d\s/–-]+$/.test(b.text)), seen = new Map<string, number>();
  for (const h of heads) seen.set(h.text!, (seen.get(h.text!) ?? 0) + 1);
  const header = [...seen].filter(([, n]) => n > 1).map(([t]) => t)[0] ?? "";
  const body = joined(flowing(all.filter((b) => b.type !== "footer" && !(b.type === "header" && (b.text === header || /^[\d\s/–-]+$/.test(b.text ?? "") || (seen.get(b.text!) ?? 0) > 1))))) as Array<PdfBlock & { page: number }>;

  // The title written above a chart was taken for a title of the document.
  for (let i = body.length - 1; i > 0; i--) {
    const b = body[i], t = body[i - 1], up = body[i - 2];
    if (b.type !== "picture" || !b.chart || t.type !== "heading" || !t.box || !b.box || DEPTH.test(t.text ?? "") || b.box[1] - t.box[3] > 26) continue;
    const words = (x?: string) => new Set((x ?? "").toLowerCase().split(/[^\p{L}\d]+/u).filter((w) => w.length > 3)), mine = words(t.text), cap = words(body[i + 1]?.text);
    if (!(up?.type === "heading" || (mine.size > 1 && [...mine].filter((w) => cap.has(w)).length * 2 > mine.size))) continue;
    if (b.chart && !b.chart.title) b.chart = { ...b.chart, title: t.text! };
    else continue;
    body.splice(i - 1, 1);
    i--;
  }

  // The levels of the titles: by their numbers, otherwise by their sizes.
  const titles = body.filter((b) => b.type === "heading" || b.type === "title"), sizes = [...new Set(titles.map((b) => Math.round(b.size ?? base * 1.2)))].sort((a, b) => b - a);
  const main = titles.find((b) => b.type === "title") ?? (titles[0] && titles[0].page === pages[0].page && Math.round(titles[0].size ?? 0) >= sizes[0] ? titles[0] : undefined);
  const steps = sizes.filter((z) => titles.some((b) => b !== main && Math.round(b.size ?? base * 1.2) === z));
  const first = titles.find((b) => b !== main && /^\s*\d{1,2}\s*[.)-]\s*[^\d\s]/.test(b.text ?? ""));
  const level = (b: PdfBlock): number => {
    const m = DEPTH.exec(b.text ?? "");
    if (m?.[1]?.includes(".")) return Math.min(3, m[1].split(".").length);
    // "1. … 2. … 3. …" are of the same level, also when a scan gives them other sizes.
    if (m?.[1] && b !== first) return first ? level(first) : 1;
    return Math.min(3, 1 + Math.max(0, steps.findIndex((z) => Math.round(b.size ?? base * 1.2) >= z - 0.5)));
  };
  const LEVELS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];

  const run = (text: string, more: Record<string, unknown> = {}) => new TextRun({ text, size, font: "Arial", rightToLeft: arabic(text), ...more });
  const para = (text: string, more: Record<string, unknown> = {}, style: Record<string, unknown> = {}) => new Paragraph({ bidirectional: arabic(text), alignment: AlignmentType.START, spacing: { after: 120, line: 276 }, children: [run(text, style)], ...more });
  const caption = (text: string, before = false) => para(text, { alignment: AlignmentType.CENTER, keepNext: before, spacing: { before: before ? 160 : 40, after: before ? 60 : 200 } }, before ? { bold: true, color: GREEN } : { size: size - 3, italics: true, color: "5A6660" });
  const small = (text: string) => para(text, { alignment: AlignmentType.CENTER, spacing: { before: 20, after: 100 } }, { size: size - 5, color: "8A5A1C" });
  const png = (data: Buffer, w: number, h: number, wide: number, name?: string, tall = 560) => {
    const k = Math.min(wide / w, tall / h);
    return new ImageRun({ type: "png", data, transformation: { width: Math.round(w * k), height: Math.round(h * k) }, ...(name ? { altText: { name, title: name, description: name } } : {}) });
  };
  const centre = (children: ImageRun[], keepNext = false) => new Paragraph({ alignment: AlignmentType.CENTER, keepNext, spacing: { before: 60, after: 60 }, children });
  const own = (b: PdfBlock, wide = W) => {
    const asked = b.box ? ((b.box[2] - b.box[0]) * 96) / 72 : b.width!;
    return png(fs.readFileSync(b.file!), b.width!, b.height!, Math.min(wide, asked * 1.05), undefined, 640);
  };
  const grid = (rows: string[][], wide = W * 15) => wordTable({ type: "table", box: null, rows, heads: [0], size: size / 2 - 1 }, wide / 20, base, true, true);
  /** The original picture beside the one that was drawn again. */
  const side = (a: ImageRun, b: ImageRun) => {
    const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" }, borders = { top: none, bottom: none, left: none, right: none }, half = (W * 15) / 2;
    const cell = (label: string, im: ImageRun) => new TableCell({ width: { size: half, type: WidthType.DXA }, borders, verticalAlign: "bottom", children: [para(label, { alignment: AlignmentType.CENTER, spacing: { after: 40 } }, { size: size - 5, color: "6B7570" }), new Paragraph({ alignment: AlignmentType.CENTER, children: [im] })] });
    return new Table({ layout: TableLayoutType.FIXED, width: { size: half * 2, type: WidthType.DXA }, columnWidths: [half, half], visuallyRightToLeft: rtl, borders: { ...borders, insideHorizontal: none, insideVertical: none }, rows: [new TableRow({ cantSplit: true, children: [cell(T.original, a), cell(T.redrawn, b)] })] });
  };

  const drawChart = async (b: PdfBlock & { page: number }, named: boolean): Promise<Array<Paragraph | Table>> => {
    const c = b.chart!;
    charts.push(c);
    count.charts++;
    const name = `nabih-chart-${charts.length}`, r = await svgToPng(chartSvg(c)).catch(() => null);
    // Without a browser to draw it, the original picture is what the other programs show.
    const im = (wide: number) => (r ? png(r.png, 1280, 640, wide, name) : png(fs.readFileSync(b.file!), b.width!, b.height!, wide, name));
    const out: Array<Paragraph | Table> = c.title && !named ? [caption(c.title, true)] : [];
    if (c.exact) out.push(centre([im(Math.min(W, 600))], true));
    else {
      count.measured++;
      out.push(side(own(b, W / 2 - 14), im(W / 2 - 14)), small(T.measured));
    }
    const rest = (c.rest ?? []).filter((x) => x !== c.title && !titles.some((h) => h.text?.trim() === x));
    if (rest.length) out.push(para(rest.join(" · "), { alignment: AlignmentType.CENTER, spacing: { before: 0, after: 80 } }, { size: size - 5, color: "6B7570" }));
    const rows = [[T.item, ...c.series.map((s) => s.name || c.title.slice(0, 60) || T.value)], ...c.labels.map((l, i) => [l, ...c.series.map((s) => show(s.values[i], !c.exact) + (c.percent ? " %" : ""))])];
    out.push(grid(rows, Math.min(W * 15, 2600 + 2200 * c.series.length)));
    return out;
  };

  if (pages.some((x) => x.scan)) notes.push(`${pages.filter((x) => x.scan).length} page(s) of this PDF are scans: the words and figures were read on a picture, a digit can be missing; the important ones must be checked`);
  const landscape = (page: number) => { const s = pages.find((x) => x.page === page)!.size; return s[0] > s[1]; };
  const sections: Array<{ wide: boolean; children: Array<Paragraph | Table> }> = [];
  const isCaption = (b?: PdfBlock) => Boolean(b && (b.type === "caption" || (b.type === "text" && CAPTION.test(b.text ?? "") && b.text!.length < 220)));
  for (let i = 0; i < body.length; i++) {
    const b = body[i], wide = landscape(b.page);
    if (!sections.length || sections[sections.length - 1].wide !== wide) sections.push({ wide, children: [] });
    const at = sections[sections.length - 1].children, next = body[i + 1], text = b.mark ? `${b.mark} ${b.text}` : b.text ?? "";
    if (b.rows) {
      count.tables++;
      at.push(wordTable({ ...b, box: null, cols: b.cols, size: Math.min(size / 2 - 0.5, b.size ?? size / 2 - 0.5), heads: b.heads?.length ? b.heads : [0] }, ((wide ? 1.45 : 1) * W * 15) / 20, base, true), new Paragraph({ spacing: { after: isCaption(next) ? 0 : 120, line: 160 }, children: [] }));
      for (const w of wrongTotals(b.rows, b.heads?.length ? b.heads : [0])) notes.push(`page ${b.page}, table ${count.tables}, column "${w.col}": the total written in the PDF is ${show(w.written)}, the rows add up to ${show(w.sum)} (left as written)`);
    } else if (b.type === "picture") {
      if (!b.file || !fs.existsSync(b.file)) continue;
      const named = isCaption(next) || isCaption(body[i - 1]), before = body[i - 1];
      if (b.chart) at.push(...(await drawChart(b, named && !b.chart.title)));
      else {
        count.pictures++;
        at.push(centre([own(b)], isCaption(next) || Boolean(b.says)));
        if (b.says) {
          count.described++;
          if (isCaption(next)) at.push(caption(next.text!)), i++;
          at.push(para(`${T.seen} ${b.says}`, { spacing: { after: 160, line: 264 } }, { size: size - 2, color: "4A5560" }));
        }
        if (/^((bar|line|pie)_chart|geographical_map)$/.test(b.kind ?? "")) kept.push(`${b.kind!.replace(/_/g, " ")} on page ${b.page}`);
      }
    } else if (b === main) at.push(new Paragraph({ heading: HeadingLevel.TITLE, bidirectional: arabic(text), alignment: AlignmentType.CENTER, spacing: { before: 120, after: 280 }, children: [run(text, { size: 40, bold: true, color: GREEN })] }));
    else if (b.type === "heading" || b.type === "title") {
      const l = level(b);
      at.push(new Paragraph({ heading: LEVELS[l], bidirectional: arabic(text), alignment: AlignmentType.START, keepNext: true, spacing: { before: l === 1 ? 320 : 220, after: 100 }, children: [run(text, { size: [0, 30, 26, 24][l], bold: true, color: l === 3 ? "333333" : GREEN })] }));
    } else if (isCaption(b)) at.push(caption(text, Boolean(next && (next.rows || next.type === "picture") && !(body[i - 1]?.type === "picture"))));
    else if (b.type === "list") at.push(para(text, b.mark || /^\d+[.)-]/.test(text) ? { indent: { start: 360, hanging: 360 }, spacing: { after: 60, line: 264 } } : { bullet: { level: 0 }, spacing: { after: 60, line: 264 } }));
    else at.push(para(text, {}, b.bold ? { bold: true } : {}));
  }
  const foot = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES], size: 16, color: "6B7570", font: "Arial" })] })] });
  const margin = 1150;
  const doc = new Document({
    creator: "Nabih", title: main?.text, styles: { default: { document: { run: { font: "Arial", size } } } },
    sections: (sections.length ? sections : [{ wide: false, children: [new Paragraph({ children: [] })] }]).map((s, i) => ({
      properties: { type: i ? SectionType.NEXT_PAGE : undefined, page: { size: { width: 11906, height: 16838, orientation: s.wide ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: margin, bottom: margin, left: margin, right: margin } } },
      ...(header ? { headers: { default: new Header({ children: [para(header, { alignment: AlignmentType.CENTER }, { size: 16, color: "6B7570" })] }) } } : {}),
      footers: { default: foot }, children: s.children,
    })),
  });
  if (kept.length) notes.push(`could not be read exactly, so the original picture is kept: ${kept.slice(0, 8).join(", ")}${kept.length > 8 ? "…" : ""}`);
  return { data: await withCharts(await Packer.toBuffer(doc), charts), pages: pages.length, ...count, notes };
}
