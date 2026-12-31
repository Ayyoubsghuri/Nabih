/**
 * Pictures for documents: a file of the work folder, an address, or words to look for in the free pictures of
 * Wikimedia Commons (else the picture of the Wikipedia article). And their place on a PowerPoint slide.
 */
import fs from "fs";
import path from "path";
import { OUT, rel, safeName } from "./config.ts";
import { urlProblem } from "./browser.ts";
import { findImage } from "./files.ts";
import { getBytes } from "./news.ts";
import { svgToPng } from "./render.ts";

export interface Picture { data: Buffer; ext: "png" | "jpg"; w: number; h: number; from: string; note?: string }

/** Any picture as PNG or JPEG with its real size (phone photos the right way up, huge ones made smaller). */
export async function asPicture(buf: Buffer, from: string, svg = false): Promise<Picture> {
  if (svg || /^\s*(<\?xml|<svg|<!--)/.test(buf.subarray(0, 200).toString("utf-8"))) {
    const r = await svgToPng(buf.toString("utf-8")).catch(() => null);
    if (r) return { data: r.png, ext: "png", w: r.width, h: r.height, from };
  }
  const { createCanvas, loadImage } = (await import("@napi-rs/canvas")) as any;
  const img = await loadImage(buf);
  if (!img.width || !img.height) throw new Error("not a picture");
  const png = buf[0] === 0x89 && buf[1] === 0x50;
  const jpg = buf[0] === 0xff && buf[1] === 0xd8;
  const k = Math.min(1, 2200 / Math.max(img.width, img.height));
  if (png && k === 1 && buf.length < 4e6) return { data: buf, ext: "png", w: img.width, h: img.height, from };
  const c = createCanvas(Math.round(img.width * k), Math.round(img.height * k));
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return { data: jpg ? await c.encode("jpeg", 90) : await c.encode("png"), ext: jpg ? "jpg" : "png", w: c.width, h: c.height, from };
}

interface Found { title: string; url: string; credit: string }
const json = async (url: string) => {
  const r = await getBytes(url, 12_000);
  if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
  return JSON.parse(r.body.toString("utf-8"));
};
const plain = (s: unknown) => String(s ?? "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

/** Free pictures about some words, with their author and licence. */
export async function searchPictures(query: string, count = 3): Promise<Found[]> {
  const out: Found[] = [];
  let problem = "";
  const byOrder = (j: any) => Object.values((j?.query?.pages ?? {}) as Record<string, any>).sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0)) as any[];
  try {
    const j = await json(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=20&gsrsearch=${encodeURIComponent(`filetype:bitmap ${query}`)}&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=1280`);
    for (const p of byOrder(j)) {
      const i = p.imageinfo?.[0];
      if (!i || !/^image\/(jpeg|png|webp)$/.test(i.mime) || i.width < 500 || i.height < 300 || i.width / i.height > 4 || i.height / i.width > 2.5) continue;
      out.push({ title: plain(p.title).replace(/^File:|\.\w+$/g, ""), url: i.thumburl || i.url, credit: [plain(i.extmetadata?.Artist?.value).slice(0, 80), plain(i.extmetadata?.LicenseShortName?.value), "Wikimedia Commons"].filter(Boolean).join(", ") });
    }
  } catch (err: any) {
    problem = String(err?.message ?? err);
  }
  if (!out.length) for (const lang of /[\u0600-\u06FF]/.test(query) ? ["ar", "fr"] : ["fr", "en"]) {
    try {
      const j = await json(`https://${lang}.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=6&gsrsearch=${encodeURIComponent(query)}&prop=pageimages&piprop=thumbnail&pithumbsize=1280`);
      for (const p of byOrder(j)) if (p.thumbnail?.source && p.thumbnail.width >= 300) out.push({ title: plain(p.title), url: p.thumbnail.source, credit: `Wikipedia (${lang}), article ${plain(p.title)}` });
    } catch (err: any) {
      problem = String(err?.message ?? err);
    }
    if (out.length) break;
  }
  if (!out.length && problem) throw new Error(`the picture search did not answer (${problem.slice(0, 80)}): no connection?`);
  return out.slice(0, count);
}

async function fromWeb(url: string): Promise<Buffer> {
  const bad = urlProblem(url);
  if (bad) throw new Error(bad);
  const r = await getBytes(url, 25_000);
  if (r.status >= 400) throw new Error(`HTTP ${r.status}`);
  if (/text\/html/.test(r.type)) throw new Error("this address is a page, not a picture");
  return r.body;
}

let web = true;
/** The user can switch the web tools off. */
export const allowWebPictures = (yes: boolean) => void (web = yes);

/** A file, an address, or words to search. */
export async function getPicture(src: string, used = new Set<string>()): Promise<Picture> {
  const s = String(src ?? "").trim();
  if (!s) throw new Error("no picture given");
  if (!web && (/^https?:\/\//i.test(s) || !findImage(s))) throw new Error(`"${s}" is not a file here, and the web tools are switched off in the settings`);
  if (/^https?:\/\//i.test(s)) return asPicture(await fromWeb(s), s);
  const here = findImage(s);
  if (here) return { ...(await asPicture(fs.readFileSync(here.path), rel(here.path), /\.svg$/i.test(here.path))), note: here.note || undefined };
  // A file name is never sent to the web.
  if (/\.(png|jpe?g|svg|gif|bmp|webp|avif|tiff?)$/i.test(s) || /[\\/]/.test(s)) throw new Error(`${s} does not exist (use list_files for the exact name, or give words to find a free picture on the web)`);
  const found = await searchPictures(s, 8);
  for (const f of [...found.filter((x) => !used.has(x.url)), ...found.filter((x) => used.has(x.url))]) {
    try {
      used.add(f.url);
      return { ...(await asPicture(await fromWeb(f.url), f.title)), note: `"${s}": free picture found on the web: "${f.title}" (${f.credit})` };
    } catch {
      /* the next one */
    }
  }
  throw new Error(`no free picture found for "${s}": use other words (English or French, the thing to see) or a file`);
}

/** Tool: free pictures saved in the results, for a document or for the user. */
export async function find_pictures(a: { query?: string; count?: number }): Promise<{ text: string; links?: string[] }> {
  const query = String(a.query ?? "").trim();
  if (!query) return { text: "ERROR: give query: what the picture must show" };
  const n = Math.min(8, Math.max(1, Math.trunc(Number(a.count)) || 3));
  const found = await searchPictures(query, n + 3);
  const files: string[] = [];
  const lines: string[] = [];
  fs.mkdirSync(OUT, { recursive: true });
  for (const f of found) {
    if (files.length >= n) break;
    try {
      const p = await asPicture(await fromWeb(f.url), f.title);
      const base = safeName(f.title).slice(0, 50).trim() || "picture";
      let out = path.join(OUT, `${base}.${p.ext}`);
      for (let i = 2; fs.existsSync(out); i++) out = path.join(OUT, `${base}_${i}.${p.ext}`);
      fs.writeFileSync(out, p.data);
      files.push(out);
      lines.push(`- ${rel(out)} (${p.w}×${p.h}) — ${f.credit}`);
    } catch {
      /* the next one */
    }
  }
  if (!files.length) return { text: `ERROR: no free picture found for "${query}". Try other words (English or French), or web_download.` };
  return { text: `${files.length} free picture(s) saved:\n${lines.join("\n")}\nTo put one in a file: edit_powerpoint add_images, create_presentation image, or a line ![caption](path) in write_report.`, links: files };
}

// ------------------------------------------------------------------ the place on a slide
export interface Box { x: number; y: number; w: number; h: number }
interface Shape extends Box { xml: string; at: number; tag: string; title: boolean; text: string; own: boolean; empty: boolean }

/** The elements directly on the slide, in order. */
function shapesOf(xml: string): Array<{ xml: string; at: number; tag: string }> {
  const out: Array<{ xml: string; at: number; tag: string }> = [];
  const re = /<(\/?)p:(sp|pic|graphicFrame|grpSp|cxnSp)(?=[\s>/])[^>]*?(\/?)>/g;
  let depth = 0, start = 0, tag = "";
  for (let m; (m = re.exec(xml)); ) {
    if (m[3]) continue;
    if (!m[1]) {
      if (depth++ === 0) (start = m.index), (tag = m[2]);
    } else if (--depth === 0) out.push({ xml: xml.slice(start, m.index + m[0].length), at: start, tag });
  }
  return out;
}
const xfrm = (xml: string): Box | null => {
  const m = /<(?:a|p):xfrm\b[^>]*>\s*<a:off x="(-?\d+)" y="(-?\d+)"\/>\s*<a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(xml);
  return m ? { x: +m[1], y: +m[2], w: +m[3], h: +m[4] } : null;
};
const holder = (xml: string) => {
  const m = /<p:ph\b([^>]*?)\/?>/.exec(xml);
  return m ? { type: /type="([^"]+)"/.exec(m[1])?.[1] ?? "body", idx: /idx="([^"]+)"/.exec(m[1])?.[1] ?? "" } : null;
};
const textOf = (xml: string) => [...xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => m[1]).join(" ").trim();
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const fit = (b: Box, ratio: number): Box => {
  const w = Math.min(b.w, b.h * ratio), h = w / ratio;
  return { x: Math.round(b.x + (b.w - w) / 2), y: Math.round(b.y + (b.h - h) / 2), w: Math.round(w), h: Math.round(h) };
};

/** The empty rectangle of the slide where a picture of these proportions is the biggest. */
function freePlace(area: Box, taken: Box[], ratio: number): Box | null {
  const N = 24, M = 16, cw = area.w / N, ch = area.h / M;
  const busy = Array.from({ length: M }, (_, j) => Array.from({ length: N }, (_, i) => taken.some((t) => hits({ x: area.x + i * cw + 1, y: area.y + j * ch + 1, w: cw - 2, h: ch - 2 }, t))));
  let best: Box | null = null, size = 0;
  for (let y0 = 0; y0 < M; y0++) {
    const open = Array(N).fill(true);
    for (let y1 = y0; y1 < M; y1++) {
      for (let i = 0; i < N; i++) if (busy[y1][i]) open[i] = false;
      for (let i = 0, s = 0; i <= N; i++) if (i === N || !open[i]) {
        if (i > s) {
          const b = { x: area.x + s * cw, y: area.y + y0 * ch, w: (i - s) * cw, h: (y1 - y0 + 1) * ch };
          const f = fit(b, ratio);
          if (f.w * f.h > size * 1.001) (size = f.w * f.h), (best = b);
        }
        s = i + 1;
      }
    }
  }
  return best;
}

export type Side = "auto" | "left" | "right" | "top" | "bottom" | "full" | "background";

/** Puts a picture on a slide: beside what is written, the text making room when the slide is full. */
export function placePicture(o: { xml: string; layouts: string[]; size: { w: number; h: number }; rid: string; ratio: number; name: string; side?: Side; replace?: boolean }): { xml: string; said: string; ok: boolean } {
  const { size: S, ratio } = o;
  let xml = o.xml;
  const parents = o.layouts.map((l) => shapesOf(l).map((s) => ({ ph: holder(s.xml), box: xfrm(s.xml) })));
  const inherited = (ph: { type: string; idx: string }): Box | null => {
    const kind = (t: string) => t.replace("ctrTitle", "title").replace("subTitle", "body").replace("obj", "body");
    for (const p of parents) {
      const hit = p.find((s) => s.box && s.ph && ph.idx && s.ph.idx === ph.idx) ?? p.find((s) => s.box && s.ph && kind(s.ph.type) === kind(ph.type));
      if (hit) return hit.box;
    }
    return null;
  };
  const read = (): Shape[] => shapesOf(xml).flatMap((s) => {
    const ph = holder(s.xml);
    const own = xfrm(s.xml);
    const box = own ?? (ph ? inherited(ph) : null);
    if (!box || (ph && /^(dt|ftr|sldNum)$/.test(ph.type))) return [];
    const text = textOf(s.xml);
    return [{ ...s, ...box, own: Boolean(own), text, title: /title/i.test(ph?.type ?? ""), empty: s.tag === "sp" && Boolean(ph) && !text && !/<a:blip/.test(s.xml) }];
  });
  let shapes = read();
  const ids = [...xml.matchAll(/<p:cNvPr\b[^>]*\bid="(\d+)"/g)].map((m) => Number(m[1]));
  const pic = (b: Box) => `<p:pic><p:nvPicPr><p:cNvPr id="${Math.max(1, ...ids) + 1}" name="${o.name}" descr="${o.name}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${o.rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${b.x}" y="${b.y}"/><a:ext cx="${b.w}" cy="${b.h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
  const cut = (s: Shape, by = "") => (xml = xml.slice(0, s.at) + by + xml.slice(s.at + s.xml.length));
  const end = (p: string) => {
    const tail = Math.max(xml.lastIndexOf("</p:spTree>"), 0);
    const ext = xml.lastIndexOf("<p:extLst>", tail);
    const at = ext > xml.lastIndexOf("</p:pic>", tail) && ext > xml.lastIndexOf("</p:sp>", tail) && ext > xml.lastIndexOf("</p:graphicFrame>", tail) && ext > xml.lastIndexOf("</p:grpSp>", tail) && ext > xml.lastIndexOf("</p:cxnSp>", tail) && ext > 0 ? ext : tail;
    xml = xml.slice(0, at) + p + xml.slice(at);
  };

  if (o.replace) {
    const old = shapes.filter((s) => s.tag === "pic").sort((a, b) => b.w * b.h - a.w * a.h)[0];
    if (!old) return { xml: o.xml, said: "there is no picture to replace on this slide", ok: false };
    cut(old, pic(fit(old, ratio)));
    return { xml, said: "in the place of the old picture", ok: true };
  }
  if (o.side === "background" || o.side === "full") {
    // Fills the slide; what goes beyond the edges is cropped.
    const r = S.w / S.h, k = ratio > r ? (1 - r / ratio) / 2 : (1 - ratio / r) / 2, c = Math.round(k * 100000);
    const p = pic({ x: 0, y: 0, w: S.w, h: S.h }).replace("<a:stretch>", `<a:srcRect ${ratio > r ? `l="${c}" r="${c}"` : `t="${c}" b="${c}"`}/><a:stretch>`);
    if (o.side === "full") end(p);
    else {
      const first = shapesOf(xml)[0]?.at ?? xml.lastIndexOf("</p:spTree>");
      xml = xml.slice(0, first) + p + xml.slice(first);
    }
    return { xml, said: o.side === "full" ? "on the whole slide (it covers the text)" : "behind the text", ok: true };
  }

  // Empty boxes ("Click to add text") give their place to the picture.
  const solid = (s: Shape) => !s.empty && !(s.w > S.w * 0.92 && s.h > S.h * 0.92) && s.h > S.h * 0.025 && s.w > S.w * 0.025;
  const title = shapes.filter((s) => solid(s) && s.y < S.h * 0.3 && s.h < S.h * 0.35).filter((s) => s.title || (s.text && s.y + s.h < S.h * 0.36)).sort((a, b) => Number(b.title) - Number(a.title) || a.y - b.y)[0];
  const m = Math.round(S.w * 0.04);
  const top = title ? Math.max(m, title.y + title.h + Math.round(m * 0.25)) : m;
  const whole: Box = { x: m, y: top, w: S.w - 2 * m, h: S.h - top - m };
  const rtl = /rtl="1"/.test(xml) || /[\u0600-\u06FF]/.test(shapes.map((s) => s.text).join(""));
  const side = o.side && o.side !== "auto" ? o.side : null;
  const part = (s: string | null, k = 0.45): Box => s === "left" ? { ...whole, w: whole.w * k } : s === "right" ? { ...whole, x: whole.x + whole.w * (1 - k), w: whole.w * k }
    : s === "top" ? { ...whole, h: whole.h * k } : s === "bottom" ? { ...whole, y: whole.y + whole.h * (1 - k), h: whole.h * k } : whole;
  const pad = Math.round(S.w * 0.012);
  const taken = () => shapes.filter((s) => solid(s)).map((s) => ({ x: s.x - pad, y: s.y - pad, w: s.w + 2 * pad, h: s.h + 2 * pad }));
  const share = (b: Box | null) => { if (!b) return 0; const f = fit(b, ratio); return (f.w * f.h) / (S.w * S.h); };
  let place = freePlace(part(side), taken(), ratio);
  let moved = false;
  if (share(place) < 0.12) {
    // The wide texts leave one side to the picture, their letters smaller if they no longer fit.
    const to = side === "left" || side === "right" ? side : rtl ? "left" : "right";
    const room = part(to), keepX = to === "left" ? room.x + room.w + pad * 2 : whole.x, keepW = whole.w - room.w - pad * 2;
    const wide = shapes.filter((s) => s.tag === "sp" && s !== title && s.text && solid(s) && hits(s, room) && s.y + s.h > top);
    const others = shapes.filter((s) => solid(s) && s !== title && !wide.includes(s) && hits(s, room));
    if (wide.length && !others.length) {
      for (const s of [...wide].sort((a, b) => b.at - a.at)) {
        const y = Math.max(s.y, Math.min(s.y, S.h - m)), h = Math.min(s.h, S.h - y - Math.round(m / 2));
        const x = Math.max(keepX, Math.min(s.x, keepX + keepW * 0.5)), w = Math.min(s.w, keepX + keepW - x);
        let n = s.xml;
        const box = `<a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm>`;
        n = s.own ? n.replace(/<a:xfrm\b[\s\S]*?<\/a:xfrm>/, box) : /<p:spPr\s*\/>/.test(n) ? n.replace(/<p:spPr\s*\/>/, `<p:spPr>${box}</p:spPr>`) : n.replace(/<p:spPr([^>]*)>/, `<p:spPr$1>${box}`);
        const pt = Math.max(...[...n.matchAll(/\bsz="(\d+)"/g)].map((q) => Number(q[1]) / 100), 0) || 24;
        const lines = (k: number) => (n.match(/<a:p>[\s\S]*?<\/a:p>|<a:p\s[\s\S]*?<\/a:p>/g) ?? []).reduce((q, p) => q + Math.max(1, Math.ceil((textOf(p).length * pt * k * 0.52 * 12700) / Math.max(1, w * 0.92))), 0) * pt * k * 1.25 * 12700;
        let k = 1;
        while (k > 0.45 && lines(k) > h) k -= 0.05;
        if (k < 1) {
          const auto = `<a:normAutofit fontScale="${Math.round(k * 100) * 1000}" lnSpcReduction="10000"/>`;
          n = n.replace(/<a:(normAutofit|spAutoFit|noAutofit)\b[^>]*\/>/g, "").replace(/<a:bodyPr([^>]*?)\/>/, `<a:bodyPr$1>${auto}</a:bodyPr>`);
          if (!n.includes(auto)) n = n.replace(/(<a:bodyPr[^>]*>)/, `$1${auto}`);
        }
        xml = xml.slice(0, s.at) + n + xml.slice(s.at + s.xml.length);
        moved = true;
      }
      shapes = read();
      place = freePlace(room, taken().filter((t) => !title || t.y > title.y), ratio) ?? room;
    }
  }
  if (share(place) < 0.02) return { xml: o.xml, said: "there is no room on this slide: duplicate it or use position background", ok: false };
  for (const s of shapes.filter((q) => q.empty && !q.title && hits(q, fit(place!, ratio))).sort((a, b) => b.at - a.at)) cut(s);
  end(pic(fit(place!, ratio)));
  return { xml, said: moved ? "beside the text, which was made narrower" : "in the free space", ok: true };
}
