/**
 * What a file looks like. A model that sees pictures can look at the slides it made, a page, a drawing or a part of it,
 * instead of guessing from the text; and a part of a large drawing can be kept as a picture for a slide or a report.
 */
import fs from "fs";
import path from "path";
import { htmlToPng, runInPage } from "./render.ts";

/** A part of a picture, in hundredths of its size: left, top, width, height. */
export type Part = [number, number, number, number];
export interface View { name: string; png: Buffer; w: number; h: number }

export function partOf(v: unknown): Part | undefined {
  const n = (Array.isArray(v) ? v : String(v ?? "").split(/[\s,;x%]+/)).map(Number).filter((x) => Number.isFinite(x));
  if (n.length < 4) return undefined;
  const x = Math.min(99, Math.max(0, n[0])), y = Math.min(99, Math.max(0, n[1]));
  return [x, y, Math.min(100 - x, Math.max(0.5, n[2])), Math.min(100 - y, Math.max(0.5, n[3]))];
}

const PX: Record<string, number> = { "": 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
const attr = (tag: string, name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1] ?? "";
/** The drawing, with the box it is drawn in. */
function svgBox(svg: string): { tag: string; box: number[] } | null {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0];
  if (!tag) return null;
  const vb = attr(tag, "viewBox").trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0) return { tag, box: vb };
  const size = (n: string) => { const m = /^([\d.]+)\s*([a-z]*)$/i.exec(attr(tag, n).trim()); return m ? Number(m[1]) * (PX[m[2].toLowerCase()] ?? 1) : 0; };
  return { tag, box: [0, 0, size("width") || 900, size("height") || 600] };
}
/** The largest drawing written inside a page. */
export function svgIn(html: string): string | null {
  let best = "";
  for (let at = html.search(/<svg\b/i); at >= 0; ) {
    // Drawings inside a drawing belong to it.
    const re = /<svg\b|<\/svg\s*>/gi;
    re.lastIndex = at;
    let deep = 0, end = -1;
    for (let m = re.exec(html); m; m = re.exec(html)) {
      deep += m[0][1] === "/" ? -1 : 1;
      if (!deep) { end = m.index + m[0].length; break; }
    }
    if (end < 0) break;
    if (end - at > best.length) best = html.slice(at, end);
    const next = html.slice(end).search(/<svg\b/i);
    at = next < 0 ? -1 : end + next;
  }
  if (!best) return null;
  return /\sxmlns\s*=/.test(best.slice(0, 600)) ? best : best.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
}

const CanvasKit = async () => (await import("@napi-rs/canvas")) as any;
/** At most `side` pixels on its longest side. */
async function smaller(png: Buffer, side: number): Promise<{ png: Buffer; w: number; h: number }> {
  const { createCanvas, loadImage } = await CanvasKit();
  const i = await loadImage(png), k = Math.min(1, side / Math.max(i.width, i.height));
  if (k === 1) return { png, w: i.width, h: i.height };
  const c = createCanvas(Math.round(i.width * k), Math.round(i.height * k));
  c.getContext("2d").drawImage(i, 0, 0, c.width, c.height);
  return { png: await c.encode("png"), w: c.width, h: c.height };
}

/** A drawing, or a part of it, as sharp as the part allows: it is drawn again at this size, not enlarged. */
export async function svgView(svg: string, part?: Part, side = 2000): Promise<{ png: Buffer; w: number; h: number } | null> {
  const b = svgBox(svg);
  if (!b) return null;
  let [x, y, w, h] = b.box;
  if (part) [x, y, w, h] = [x + (w * part[0]) / 100, y + (h * part[1]) / 100, (w * part[2]) / 100, (h * part[3]) / 100];
  const k = side / Math.max(w, h), W = Math.max(8, Math.round(w * k)), H = Math.max(8, Math.round(h * k));
  const root = `${b.tag.replace(/\s(width|height|viewBox|preserveAspectRatio|style)\s*=\s*("[^"]*"|'[^']*')/gi, "").replace(/\/?>$/, "")} viewBox="${x} ${y} ${w} ${h}" width="${W}" height="${H}">`;
  const at = svg.indexOf(b.tag), body = svg.slice(at + b.tag.length);
  const png = await htmlToPng(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff}svg{display:block}</style></head><body>${root}${body}</body></html>`, W, H);
  return png ? smaller(png, side) : null;
}

/** A page of the user, whole (or a part of it). A page that is above all a drawing is seen as this drawing. */
async function htmlView(file: string, part?: Part, side = 2000): Promise<{ png: Buffer; w: number; h: number } | null> {
  const html = fs.readFileSync(file, "utf-8"), svg = svgIn(html);
  if (svg && svg.length > html.length * 0.5) return svgView(svg, part, side);
  const based = html.replace(/<head\b[^>]*>/i, (t) => `${t}<base href="${encodeURI(`file:///${path.dirname(file).replace(/\\/g, "/").replace(/^\//, "")}/`)}">`);
  const tall = Math.min(9000, Math.max(300, Number(await runInPage<number>(based, "Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)").catch(() => 0)) || 900));
  const png = await htmlToPng(based, 1400, tall);
  if (!png) return null;
  if (!part) return smaller(png, Math.max(side, 1400 * (tall > 2800 ? 2 : 1)));
  const { createCanvas, loadImage } = await CanvasKit();
  const i = await loadImage(png), [x, y, w, h] = [part[0] * i.width, part[1] * i.height, part[2] * i.width, part[3] * i.height].map((v) => Math.round(v / 100));
  const c = createCanvas(w, h);
  c.getContext("2d").drawImage(i, x, y, w, h, 0, 0, w, h);
  return smaller(await c.encode("png"), side);
}

/** The slides of a presentation: six on a sheet, each with its number; one or two slides asked for are shown large. */
export async function deckViews(file: string, only?: number[]): Promise<View[]> {
  const { SLIDE_FIT, SLIDE_STYLE, deckOf, inline } = await import("./pptxView.ts");
  const d = await deckOf(file, inline), all = d.slides.map((html, i) => ({ html, n: i + 1 })).filter((s) => !only?.length || only.includes(s.n));
  const cols = all.length < 3 ? 1 : 2, w = cols === 1 ? 1280 : 800, k = w / d.width, h = Math.round(d.height * k), per = cols === 1 ? 1 : 6;
  const out: View[] = [];
  for (let i = 0; i < all.length; i += per) {
    const some = all.slice(i, i + per), rows = Math.ceil(some.length / cols), W = cols * (w + 16) + 16, H = rows * (h + 40) + 16;
    const page = `<!doctype html><html><head><meta charset="utf-8"><style>${SLIDE_STYLE}body{width:${W}px;height:${H}px;background:#777;overflow:hidden}.g{position:absolute;overflow:hidden}.g>.s{transform:scale(${k})}b.n{position:absolute;font:600 17px sans-serif;color:#fff}</style></head><body>${some
      .map((s, j) => { const x = 16 + (j % cols) * (w + 16), y = 12 + Math.floor(j / cols) * (h + 40); return `<b class="n" style="left:${x}px;top:${y - 4}px">Slide ${s.n}</b><div class="g" style="left:${x}px;top:${y + 20}px;width:${w}px;height:${h}px">${s.html}</div>`; }).join("")}<script>${SLIDE_FIT}</script></body></html>`;
    const png = await htmlToPng(page, W, H);
    if (!png) return out;
    const r = await smaller(png, Math.max(W, H));
    out.push({ name: `slide${some.length > 1 ? "s" : ""} ${some[0].n}${some.length > 1 ? `–${some[some.length - 1].n}` : ""}`, ...r });
  }
  return out;
}

async function pdfViews(file: string, only?: number[]): Promise<View[]> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: fs.readFileSync(file) });
  try {
    const r = await parser.getScreenshot({ partial: only?.length ? only.slice(0, 10) : [1, 2, 3, 4], desiredWidth: 1300, imageDataUrl: false, imageBuffer: true } as any);
    return (r.pages as any[]).map((p) => ({ name: `page ${p.pageNumber}`, png: Buffer.from(p.data), w: p.width, h: p.height }));
  } finally {
    await parser.destroy();
  }
}

export const SEEN = /\.(png|jpe?g|webp|bmp|gif|svg|html?|pptx|pdf)$/i;
/** What to show of a file. `pages`: slides or pages. */
export async function viewsOf(file: string, o: { part?: Part; pages?: number[] } = {}): Promise<View[]> {
  const ext = path.extname(file).toLowerCase(), name = path.basename(file);
  if (ext === ".pptx") return deckViews(file, o.pages);
  if (ext === ".pdf") return pdfViews(file, o.pages);
  let r: { png: Buffer; w: number; h: number } | null;
  if (ext === ".svg") r = await svgView(fs.readFileSync(file, "utf-8"), o.part);
  else if (/^\.html?$/.test(ext)) r = await htmlView(file, o.part);
  else {
    const { createCanvas, loadImage } = await CanvasKit();
    const i = await loadImage(fs.readFileSync(file)), p = o.part ?? [0, 0, 100, 100];
    const [x, y, w, h] = [(p[0] * i.width) / 100, (p[1] * i.height) / 100, (p[2] * i.width) / 100, (p[3] * i.height) / 100].map(Math.round);
    const k = Math.min(1, 1600 / Math.max(w, h)), c = createCanvas(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(i, x, y, w, h, 0, 0, c.width, c.height);
    r = { png: await c.encode("png"), w: c.width, h: c.height };
  }
  return r ? [{ name, ...r }] : [];
}
/** As it is sent to a model. */
export async function asSent(v: View): Promise<string> {
  const { createCanvas, loadImage } = await CanvasKit();
  const i = await loadImage(v.png), c = createCanvas(i.width, i.height);
  c.getContext("2d").drawImage(i, 0, 0);
  return (await c.encode("jpeg", 88)).toString("base64");
}

/** The words of a page or a drawing without its code, and what is drawn. */
export function pageText(raw: string): string {
  const un = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&#x([\da-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
  const body = raw.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, "");
  const drawings: string[] = [];
  const title = un(/<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(body)?.[1] ?? "").trim();
  const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
  const html = body.replace(/<head\b[\s\S]*?<\/head>/i, "").replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, (svg) => {
    const words = [...svg.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)].map((m) => un(m[1].replace(/<\/?tspan\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "")).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim()).filter(Boolean);
    drawings.push(`[A drawing (SVG): ${count(svg, /<(path|line|polyline)\b/gi)} lines, ${count(svg, /<(rect|polygon|circle|ellipse)\b/gi)} shapes, ${count(svg, /<image\b/gi)} pictures, ${words.length} texts. To see it: look_at_image. Its texts, one block for each:]\n${words.join("\n\n")}`);
    return `\n\u0000${drawings.length - 1}\u0000\n`;
  });
  const text = un(html.replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/table)\b[^>]*>/gi, "\n").replace(/<\/t[dh]>/gi, " | ").replace(/<li\b[^>]*>/gi, "- ").replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n${"#".repeat(Number(n))} `).replace(/<[^>]+>/g, ""));
  return `${title ? `Title of the page: ${title}\n\n` : ""}${text.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim().replace(/\u0000(\d+)\u0000/g, (_, i) => drawings[Number(i)])}`;
}
