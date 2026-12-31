/**
 * A file shown inside the phone app: tables as rows, Word as text, PDF, slides and pictures as images. The computer prepares it, so the
 * phone needs no other program, and nothing of the file is run there.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { PREVIEW_DIR } from "../config.ts";
import { TABLE, loadFrame, studioFileFor } from "../files.ts";
import { asSent, viewsOf } from "../view.ts";

const TEXT = /\.(txt|md|csv|tsv|json|srt|vtt|log|xml|ya?ml|js|ts|py|css|sql|ini)$/i, PICTURE = /\.(png|jpe?g|webp|bmp|gif|svg|html?)$/i, PAGES = /\.(pdf|pptx)$/i;
/** Rows, columns and letters sent at once. */
const ROWS = 200, COLS = 60, LETTERS = 150_000;

/** The letters of the PDF files that do not carry their own (Helvetica, Times, Chinese…): they come with pdf.js. */
const letters = () => {
  try {
    const at = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")).replace(/\\/g, "/");
    return { standardFontDataUrl: `${at}/standard_fonts/`, cMapUrl: `${at}/cmaps/`, cMapPacked: true };
  } catch { return {}; }
};
/** The PDF being read stays open for a while: its pages are asked for one by one. */
let pdf: { key: string; parser: any; pages: number; t: NodeJS.Timeout } | null = null;
let turn: Promise<unknown> = Promise.resolve();
/** One page after the other: drawing them is heavy. */
const inTurn = <T>(f: () => Promise<T>): Promise<T> => { const p = turn.then(f, f); turn = p.catch(() => {}); return p; };
async function shut() { const p = pdf; pdf = null; if (p) clearTimeout(p.t), await p.parser.destroy().catch(() => {}); }
async function openPdf(file: string) {
  const key = `${file}|${fs.statSync(file).mtimeMs}`;
  if (pdf?.key !== key) {
    await shut();
    const { PDFParse } = await import("pdf-parse");
    const parser: any = new PDFParse({ data: fs.readFileSync(file), ...letters() });
    try { pdf = { key, parser, pages: (await parser.load()).numPages, t: setTimeout(() => {}, 0) }; } catch (e) { await parser.destroy().catch(() => {}); throw e; }
  }
  clearTimeout(pdf!.t);
  pdf!.t = setTimeout(() => void inTurn(shut), 90_000);
  pdf!.t.unref();
  return pdf!;
}
/** A slide without the grey border and its number (deckViews: 1280 wide, 16 around it, 32 above). */
async function onlySlide(v: { name: string; png: Buffer; w: number; h: number }) {
  const { createCanvas, loadImage } = await import("@napi-rs/canvas"), i = await loadImage(v.png), k = i.width / 1312, w = Math.round(1280 * k), h = Math.round(i.height - 56 * k), c = createCanvas(w, h);
  c.getContext("2d").drawImage(i, Math.round(16 * k), Math.round(32 * k), w, h, 0, 0, w, h);
  return { ...v, png: await c.encode("png"), w, h };
}
const drawn = new Map<string, string>();
/** A page as a picture, kept while it is likely to be looked at again. */
async function picture(file: string, page: number): Promise<string> {
  const key = `${file}|${fs.statSync(file).mtimeMs}|${page}`, had = drawn.get(key);
  if (had) return had;
  const view = /\.pdf$/i.test(file)
    ? await (async () => { const r = await (await openPdf(file)).parser.getScreenshot({ partial: [page], desiredWidth: 1400, imageDataUrl: false, imageBuffer: true }), p = r.pages[0]; return p && { name: "", png: Buffer.from(p.data), w: p.width, h: p.height }; })()
    : (await viewsOf(file, /\.pptx$/i.test(file) ? { pages: [page] } : {}))[0];
  if (!view) throw new Error("The computer cannot draw this page.");
  const data = `data:image/jpeg;base64,${await asSent(/\.pptx$/i.test(file) ? await onlySlide(view) : view)}`;
  drawn.set(key, data);
  if (drawn.size > 30) drawn.delete(drawn.keys().next().value!);
  return data;
}
async function pagesOf(file: string) {
  if (/\.pdf$/i.test(file)) return (await openPdf(file)).pages;
  const { deckOf, inline } = await import("../pptxView.ts");
  return (await deckOf(file, inline)).slides.length;
}

/** full: the file, already allowed. q: page of a PDF, sheet and first row of a table, picture of a Word file. */
export async function look(full: string, file: string, q: URLSearchParams): Promise<Record<string, unknown>> {
  const pic = q.get("picture");
  if (pic) {
    // The pictures of a Word file, saved under a name made from what they show.
    if (!/^[0-9a-f]{16}\.(png|jpe?g|gif|webp|bmp)$/.test(pic) || !fs.existsSync(path.join(PREVIEW_DIR, pic))) throw new Error("This picture is not there.");
    return { image: await inTurn(() => picture(path.join(PREVIEW_DIR, pic), 1)) };
  }
  if (TABLE.test(full)) {
    const f = loadFrame(file, q.get("sheet") ?? ""), from = Math.max(0, Math.floor(Number(q.get("from")) || 0)), columns = f.columns.slice(0, COLS);
    return {
      kind: "table", sheets: f.sheets.slice(0, 60), sheet: f.sheet, columns, more: Math.max(0, f.columns.length - COLS), total: f.rows.length, from,
      rows: f.rows.slice(from, from + ROWS).map((r) => columns.map((c) => (r[c] === null || r[c] === undefined ? "" : typeof r[c] === "number" ? r[c] : String(r[c]).slice(0, 2000)))),
    };
  }
  if (/\.docx$/i.test(full)) {
    const body = String(((await studioFileFor(file)) as any).document?.body ?? "");
    return { kind: "text", text: body.slice(0, LETTERS).replace(/!\[[^\]]*\]\(\/preview\/([\w.]+)\)/g, "\n![$1]\n"), cut: body.length > LETTERS };
  }
  if (PAGES.test(full)) {
    const page = Math.floor(Number(q.get("page")) || 0);
    return inTurn(async () => (page > 0 ? { image: await picture(full, page) } : { kind: "pages", pages: await pagesOf(full), slides: /\.pptx$/i.test(full) }));
  }
  if (PICTURE.test(full)) return q.get("page") ? { image: await inTurn(() => picture(full, 1)) } : { kind: "pages", pages: 1 };
  if (TEXT.test(full)) {
    const size = fs.statSync(full).size, b = Buffer.alloc(Math.min(size, LETTERS * 2)), d = fs.openSync(full, "r");
    try { fs.readSync(d, b, 0, b.length, 0); } finally { fs.closeSync(d); }
    const text = b.toString("utf-8").replace(/^\ufeff/, "");
    return { kind: "text", text: text.slice(0, LETTERS), cut: size > b.length || text.length > LETTERS, plain: !/\.md$/i.test(full) };
  }
  return { kind: "other" };
}
