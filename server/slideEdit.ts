/**
 * Change one slide of a PowerPoint: its words, its data (chart, table, figures), its picture, its layout, its colours.
 * What each slide made by Nabih holds is remembered beside the file (found by the content of the slide itself, so a slide changed in
 * PowerPoint is read again instead). The slide is drawn alone, then put in the place of the old one: the others are not touched.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import JSZip from "jszip";
import { CLI, FOLDER_STATE, OUT, rel, workPath } from "./config.ts";
import type { ToolOutput } from "./files.ts";
import { lookOf, type Picture, type Slide } from "./slides.ts";
import { deckBuffer, slidePage } from "./docTools.ts";
import { hexColor } from "./colors.ts";

const DIR = path.join(FOLDER_STATE, "slides"), UNDO = path.join(FOLDER_STATE, "slide-undo");
const sha = (s: string | Buffer) => crypto.createHash("sha1").update(s).digest("hex").slice(0, 20);
const AR = /[\u0600-\u06ff]/;

/** What a slide holds, with its own colours. */
export interface Spec {
  cover?: boolean; title: string; subtitle?: string; label?: string; bullets: string[]; layout?: string; notes?: string;
  table?: { columns: string[]; rows: unknown[][] }; chart?: { type: string; data: Array<{ label: string; value: number }> }; compare?: Slide["compare"];
  source?: string; /** The picture: its file in the store. */ picture?: { file: string; w: number; h: number; photo?: boolean };
  theme?: string; accent?: string; background?: string; title_color?: string; text_color?: string; text_size?: number;
}
const FIELDS = ["title", "subtitle", "label", "bullets", "chart", "table", "compare", "image", "notes", "layout", "accent", "background", "title_color", "text_color", "text_size"];

// ---------------------------------------------------------------- memory
function store(xml: string, spec: Spec): void {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, `${sha(xml)}.json`), JSON.stringify(spec));
}
function recall(xml: string): Spec | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(DIR, `${sha(xml)}.json`), "utf-8"));
  } catch {
    return null;
  }
}
/** The slide was changed by another tool in a known way: its memory follows. */
export function moveSpec(before: string, after: string, change: (s: string) => string = (s) => s): void {
  const spec = before === after ? null : recall(before);
  if (!spec) return;
  const walk = (v: any): any => (typeof v === "string" ? change(v) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /^(file|theme|layout|type)$/.test(k) ? x : walk(x)])) : v);
  store(after, walk(spec));
}
/** The memory is not kept for ever: what has not been used for three months goes. */
function tidy(): void {
  for (const f of fs.existsSync(DIR) ? fs.readdirSync(DIR) : []) {
    const p = path.join(DIR, f);
    if (Date.now() - fs.statSync(p).mtimeMs > 90 * 86400e3) fs.rmSync(p, { force: true });
  }
}
function keepPicture(p: Picture): Spec["picture"] {
  const [, kind, data] = /^data:image\/([\w+]+);base64,(.*)$/s.exec(p.data) ?? [];
  if (!data) return undefined;
  const b = Buffer.from(data, "base64"), file = `${sha(b)}.${kind === "svg+xml" ? "svg" : kind}`;
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, file), b);
  return { file, w: p.w, h: p.h, ...(p.photo ? { photo: true } : {}) };
}
function pictureOf(s: Spec): Picture | null {
  const p = s.picture && path.join(DIR, path.basename(s.picture.file));
  if (!p || !fs.existsSync(p)) return null;
  const now = new Date();
  fs.utimesSync(p, now, now);
  const kind = path.extname(p).slice(1);
  return { data: `data:image/${kind === "svg" ? "svg+xml" : kind};base64,${fs.readFileSync(p).toString("base64")}`, w: s.picture!.w, h: s.picture!.h, ...(s.picture!.photo ? { photo: true } : {}) };
}
const specOf = (d: Slide, more: Partial<Spec>): Spec => {
  const { img, ...rest } = d;
  return { ...rest, ...more, ...(img ? { picture: keepPicture(img) } : {}) };
};
export async function rememberDeck(buf: Buffer, o: { title: string; subtitle: string; label?: string; pages: Slide[]; theme: string; accent?: string; front?: Picture | null }): Promise<void> {
  tidy();
  const zip = await JSZip.loadAsync(buf), files = await slideFiles(zip);
  const own = { theme: o.theme, accent: o.accent };
  const specs: Spec[] = [{ cover: true, title: o.title, subtitle: o.subtitle, label: o.label, bullets: [], ...own, ...(o.front ? { picture: keepPicture(o.front) } : {}) }, ...o.pages.map((d) => specOf({ ...d, label: d.label ?? o.label }, own))];
  for (const [i, f] of files.entries()) if (specs[i]) store(await zip.file(f.file)!.async("string"), specs[i]);
}

// ---------------------------------------------------------------- the parts of the file
interface Ref { id: string; rid: string; file: string }
const attr = (t: string, n: string) => new RegExp(`\\b${n}="([^"]*)"`).exec(t)?.[1] ?? "";
const relsOf = (f: string) => `${path.posix.dirname(f)}/_rels/${path.posix.basename(f)}.rels`;
const full = (from: string, target: string) => (target.startsWith("/") ? target.slice(1) : path.posix.normalize(`${path.posix.dirname(from)}/${target}`));
const read = async (zip: JSZip, f: string) => (await zip.file(f)?.async("string")) ?? "";
const relations = (xml: string) => [...xml.matchAll(/<Relationship\b[^>]*>/g)].map((m) => ({ id: attr(m[0], "Id"), type: attr(m[0], "Type").replace(/^.*\//, ""), target: attr(m[0], "Target"), outside: attr(m[0], "TargetMode") === "External" }));
async function slideFiles(zip: JSZip): Promise<Ref[]> {
  const pres = await read(zip, "ppt/presentation.xml"), rels = relations(await read(zip, "ppt/_rels/presentation.xml.rels"));
  return [...pres.matchAll(/<p:sldId\b[^>]*>/g)].map((m) => ({ id: attr(m[0], "id"), rid: attr(m[0], "r:id"), file: full("ppt/presentation.xml", rels.find((r) => r.id === attr(m[0], "r:id"))?.target ?? "") }));
}
const unx = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&amp;/g, "&");
const paragraphs = (xml: string) => (xml.match(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g) ?? []).map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => unx(m[1])).join("").trim()).filter(Boolean);

/** What a slide holds, read from the file: a slide of the user, or one changed in PowerPoint. */
async function readSlide(zip: JSZip, ref: Ref, cover: boolean): Promise<Spec> {
  const xml = await read(zip, ref.file), rels = relations(await read(zip, relsOf(ref.file)));
  const shapes = xml.match(/<p:sp>[\s\S]*?<\/p:sp>|<p:sp [\s\S]*?<\/p:sp>/g) ?? [];
  const size = (s: string) => Math.max(0, ...[...s.matchAll(/\bsz="(\d+)"/g)].map((m) => Number(m[1])));
  const words = shapes.map((s) => ({ s, t: paragraphs(s).filter((x) => !/^([←→]|\d{1,2}|\d+ \/ \d+)$/.test(x)), z: size(s), kind: /<p:ph\b[^>]*type="(\w+)"/.exec(s)?.[1] ?? "" })).filter((q) => q.t.length && !/^(sldNum|dt|ftr)$/.test(q.kind));
  // The title is the place made for it, else the largest words that are not a figure.
  const title = words.find((q) => /^(title|ctrTitle)$/.test(q.kind)) ?? words.filter((q) => /\p{L}{2}/u.test(q.t.join(""))).sort((a, b) => b.z - a.z)[0];
  const sub = words.find((q) => q !== title && q.kind === "subTitle");
  const bullets = words.filter((q) => q !== title && q !== sub).flatMap((q) => q.t);
  const out: Spec = { cover, title: title?.t.join(" ") ?? "", subtitle: sub?.t.join(" "), bullets };
  const tbl = /<a:tbl>[\s\S]*?<\/a:tbl>/.exec(xml)?.[0];
  if (tbl) {
    const rows = (tbl.match(/<a:tr\b[\s\S]*?<\/a:tr>/g) ?? []).map((r) => (r.match(/<a:tc\b[\s\S]*?<\/a:tc>/g) ?? []).map((c) => paragraphs(c).join(" ")));
    // The columns of an Arabic table made by Nabih are written from the right.
    if (/pptxgen/i.test(await read(zip, "docProps/app.xml")) && AR.test(tbl)) rows.forEach((r) => r.reverse());
    if (rows.length) out.table = { columns: rows[0], rows: rows.slice(1) };
  }
  const ch = rels.find((r) => r.type === "chart");
  if (ch) {
    const c = await read(zip, full(ref.file, ch.target)), ser = /<c:ser>[\s\S]*?<\/c:ser>/.exec(c)?.[0] ?? "";
    const list = (tag: string) => [...(new RegExp(`<c:${tag}>[\\s\\S]*?</c:${tag}>`).exec(ser)?.[0] ?? "").matchAll(/<c:pt\b[^>]*>\s*<c:v>([\s\S]*?)<\/c:v>/g)].map((m) => unx(m[1]));
    const labels = list("cat"), values = list("val").map(Number);
    let data = values.map((value, i) => ({ label: labels[i] ?? String(i + 1), value })).filter((d) => Number.isFinite(d.value));
    if (/<c:barDir val="bar"/.test(c)) data = data.reverse();
    if (data.length) out.chart = { type: /<c:(\w+)Chart>/.exec(c)?.[1].replace("doughnut", "doughnut") ?? "bar", data };
  }
  const pics = await Promise.all((xml.match(/<p:pic>[\s\S]*?<\/p:pic>/g) ?? []).map(async (p) => ({ area: Number(/<a:ext cx="(\d+)"/.exec(p)?.[1] ?? 0) * Number(/<a:ext cx="\d+" cy="(\d+)"/.exec(p)?.[1] ?? 0), file: full(ref.file, rels.find((r) => r.id === attr(p, "r:embed"))?.target ?? "") })));
  const best = pics.sort((a, b) => b.area - a.area)[0], bytes = best && (await zip.file(best.file)?.async("nodebuffer"));
  if (bytes) {
    const { asPicture } = await import("./pictures.ts");
    const g = await asPicture(bytes, best.file).catch(() => null);
    if (g) out.picture = keepPicture({ data: `data:image/${g.ext === "png" ? "png" : "jpeg"};base64,${g.data.toString("base64")}`, w: g.w, h: g.h });
  }
  return out;
}

export interface Deck { zip: JSZip; refs: Ref[]; ours: boolean; path: string }
export async function openDeck(file: string): Promise<Deck> {
  const p = workPath(file);
  if (!fs.existsSync(p)) throw new Error(`file not found: ${file}. Use list_files.`);
  if (!/\.pptx$/i.test(p)) throw new Error("only .pptx files can be changed slide by slide");
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  return { zip, refs: await slideFiles(zip), ours: /pptxgen/i.test((await read(zip, "docProps/app.xml")) + (await read(zip, "docProps/core.xml"))), path: p };
}
/** What slide n (from 1) holds. */
export async function slideSpecOf(d: Deck, n: number): Promise<Spec> {
  return recall(await read(d.zip, d.refs[n - 1].file)) ?? readSlide(d.zip, d.refs[n - 1], n === 1 && d.ours);
}
/** The same, as the model reads it. */
export function forModel(s: Spec): Record<string, unknown> {
  const { picture, cover, theme: _t, ...rest } = s;
  return JSON.parse(JSON.stringify({ ...(cover ? { kind: "title slide (its bullets are the figures at the bottom)" } : {}), ...rest, ...(picture ? { image: "keep (a picture is on this slide)" } : {}) }));
}

/** Where the changed copy goes: the user's own files are never changed. */
const targetOf = (p: string) => (CLI || p.startsWith(OUT + path.sep) ? p : path.join(OUT, path.basename(p)));
/** The file as it is, before a change. */
function keepVersion(out: string, now: Buffer, after: Buffer): void {
  const dir = path.join(UNDO, sha(out.toLowerCase()));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${Date.now()}_${sha(after)}.pptx`), now);
  for (const f of fs.readdirSync(dir).sort().slice(0, -15)) fs.rmSync(path.join(dir, f), { force: true });
}
/** A change of a presentation that can be undone. */
export async function versioned<T>(file: unknown, change: () => Promise<T>): Promise<T> {
  let p = "", before: Buffer | null = null;
  try {
    p = workPath(String(file ?? ""));
    before = fs.readFileSync(p);
  } catch { /* the tool says it */ }
  const done = await change();
  if (before) {
    const out = targetOf(p);
    const after = fs.existsSync(out) ? fs.readFileSync(out) : null;
    if (after && !after.equals(before)) keepVersion(out, before, after);
  }
  return done;
}
/** A new presentation took the place of the old one. */
export const forgetVersions = (out: string) => fs.rmSync(path.join(UNDO, sha(out.toLowerCase())), { recursive: true, force: true });
/** The versions before this one, the last at the end: none when the file was changed since by someone else (in PowerPoint): that work is not to be lost. */
function versions(out: string): string[] {
  const dir = path.join(UNDO, sha(out.toLowerCase()));
  const list = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  return list.length && fs.existsSync(out) && list[list.length - 1].includes(`_${sha(fs.readFileSync(out))}.`) ? list.map((f) => path.join(dir, f)) : [];
}
export function undoSlides(file: string): { left: number; path: string } {
  const out = targetOf(workPath(file)), last = versions(out).pop();
  if (!last) throw new Error("nothing to undo on this presentation");
  save(out, fs.readFileSync(last));
  fs.rmSync(last, { force: true });
  return { left: versions(out).length, path: rel(out) };
}
export const undoLeft = (file: string) => versions(targetOf(workPath(file))).length;
function save(out: string, data: Buffer): void {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  try {
    fs.writeFileSync(out, data);
  } catch (e: any) {
    if (/EBUSY|EPERM|EACCES/.test(String(e?.code))) throw new Error(`${path.basename(out)} is open in PowerPoint: close it there, then try again`);
    throw e;
  }
}

/** Every measure of a drawing, smaller or larger. */
const scaled = (xml: string, k: number) => (Math.abs(k - 1) < 0.005 ? xml : xml
  .replace(/<a:(off|chOff|ext|chExt)\b([^>]*)\/>/g, (t) => t.replace(/\b(x|y|cx|cy)="(-?\d+)"/g, (_m, n, v) => `${n}="${Math.round(Number(v) * k)}"`))
  .replace(/<a:(gridCol|ln|lnL|lnR|lnT|lnB|tr)\b([^>]*)>/g, (t) => t.replace(/ (w|h)="(\d+)"/g, (_m, n, v) => ` ${n}="${Math.round(Number(v) * k)}"`))
  .replace(/ (lIns|tIns|rIns|bIns|marL|marR|marT|marB|indent)="(-?\d+)"/g, (_m, n, v) => ` ${n}="${Math.round(Number(v) * k)}"`)
  .replace(/ sz="(\d+)"/g, (_m, v) => ` sz="${Math.max(100, Math.round((Number(v) * k) / 50) * 50)}"`));

/** Put a slide drawn alone in the place of slide `ref`. */
async function splice(zip: JSZip, ref: Ref, donorBuf: Buffer, o: { ours: boolean; scale: number; notes?: string; shared?: Map<string, string> }): Promise<string[]> {
  const donor = await JSZip.loadAsync(donorBuf), from = (await slideFiles(donor))[0].file, warn: string[] = [];
  let xml = await read(donor, from), types = await read(zip, "[Content_Types].xml");
  const oldRels = relations(await read(zip, relsOf(ref.file)));
  const free = (dir: string, stem: string, ext: string) => { let i = 1; while (zip.file(`${dir}/${stem}${i}.${ext}`)) i++; return `${dir}/${stem}${i}.${ext}`; };
  const kind = (ext: string, type: string) => { if (!new RegExp(`<Default\\b[^>]*Extension="${ext}"`, "i").test(types)) types = types.replace(/<Types\b[^>]*>/, (t) => `${t}<Default Extension="${ext}" ContentType="${type}"/>`); };
  const part = (f: string, type: string) => (types = types.replace("</Types>", `<Override PartName="/${f}" ContentType="${type}"/></Types>`));
  const links: string[] = [], R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const link = (id: string, type: string, target: string) => links.push(`<Relationship Id="${id}" Type="${R}/${type}" Target="${target}"/>`);
  for (const r of relations(await read(donor, relsOf(from)))) {
    const f = full(from, r.target);
    if (r.type === "image") {
      const ext = path.extname(f).slice(1).toLowerCase(), bytes = await donor.file(f)!.async("nodebuffer");
      // The same background on every slide is one file.
      let to = o.shared?.get(sha(bytes));
      if (!to) {
        to = free("ppt/media", "nabih", ext);
        zip.file(to, bytes);
        o.shared?.set(sha(bytes), to);
      }
      kind(ext, `image/${ext === "jpg" ? "jpeg" : ext === "svg" ? "svg+xml" : ext}`);
      link(r.id, "image", `../media/${path.posix.basename(to)}`);
    } else if (r.type === "chart") {
      const to = free("ppt/charts", "nabihChart", "xml");
      let c = await read(donor, f);
      if (!o.ours) c = c.replace(/typeface="Segoe UI( Light)?"/g, 'typeface="+mn-lt"');
      zip.file(to, c.replace(/ sz="(\d+)"/g, (_m, v) => ` sz="${Math.round((Number(v) * o.scale) / 50) * 50}"`));
      part(to, "application/vnd.openxmlformats-officedocument.drawingml.chart+xml");
      const inner: string[] = [];
      for (const e of relations(await read(donor, relsOf(f)))) {
        const book = full(f, e.target), ext = path.extname(book).slice(1), dest = free("ppt/embeddings", "nabihData", ext);
        const b = await donor.file(book)?.async("nodebuffer");
        if (!b) continue;
        zip.file(dest, b);
        kind(ext, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        inner.push(`<Relationship Id="${e.id}" Type="${R}/${e.type}" Target="../embeddings/${path.posix.basename(dest)}"/>`);
      }
      zip.file(relsOf(to), `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${inner.join("")}</Relationships>`);
      link(r.id, "chart", `../charts/${path.posix.basename(to)}`);
    } else if (r.type === "slideLayout") {
      let target = oldRels.find((x) => x.type === "slideLayout")?.target ?? "../slideLayouts/slideLayout1.xml";
      // In the presentation of someone else: its empty layout, so that no "Click to add a title" stays under the new drawing.
      if (!o.ours) for (const l of Object.keys(zip.files).filter((x) => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(x))) if (/<p:sldLayout\b[^>]*type="blank"/.test(await read(zip, l))) { target = `../slideLayouts/${path.posix.basename(l)}`; break; }
      link(r.id, "slideLayout", target);
    }
  }
  // The notes of the presenter stay, or are written again.
  const notes = oldRels.find((x) => x.type === "notesSlide");
  if (notes) {
    link("rIdNotes", "notesSlide", notes.target);
    if (o.notes !== undefined) {
      const f = full(ref.file, notes.target), n = await read(zip, f), clean = o.notes.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
      const body = n.replace(/(<p:ph\b[^>]*type="body"[\s\S]*?<p:txBody>[\s\S]*?)(<a:p>|<a:p )[\s\S]*?(<\/p:txBody>)/, (_m, a, _b, z) => `${a}<a:p><a:r><a:rPr lang="${AR.test(clean) ? "ar-MA" : "fr-FR"}"/><a:t>${clean}</a:t></a:r></a:p>${z}`);
      zip.file(f, body);
    }
  } else if (o.notes) warn.push("the notes for the presenter could not be added to this slide");
  if (!o.ours) xml = xml.replace(/<p:bg>[\s\S]*?<\/p:bg>/, "").replace(/<a:(latin|ea|cs) typeface="Segoe UI( Light)?"[^>]*\/>/g, (_m, t) => `<a:${t} typeface="+mn-${t === "latin" ? "lt" : t}"/>`);
  xml = scaled(xml, o.scale);
  zip.file(ref.file, xml);
  zip.file(relsOf(ref.file), `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${links.join("")}</Relationships>`);
  zip.file("[Content_Types].xml", types);
  await sweep(zip);
  return warn;
}
/** Pictures, charts and data that no slide uses any more. */
async function sweep(zip: JSZip): Promise<void> {
  for (let again = true; again; ) {
    again = false;
    const used = new Set<string>();
    for (const f of Object.keys(zip.files).filter((x) => x.endsWith(".rels"))) {
      const owner = f.replace(/_rels\/([^/]+)\.rels$/, "$1");
      for (const r of relations(await read(zip, f))) if (!r.outside) used.add(full(owner, r.target));
    }
    for (const f of Object.keys(zip.files)) if (/^ppt\/(media|charts|embeddings)\/[^/]+$/.test(f) && !zip.files[f].dir && !used.has(f)) {
      zip.remove(f), zip.remove(relsOf(f)), (again = true);
      const t = await read(zip, "[Content_Types].xml");
      zip.file("[Content_Types].xml", t.replace(new RegExp(`<Override\\b[^>]*PartName="/${f.replace(/[.]/g, "\\.")}"[^>]*/>`), ""));
    }
  }
}

const empty = (v: unknown): boolean => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && Object.values(v as object).every(empty));
/** "bigger", "1.3", "130%" */
const sizeOf = (v: unknown, now = 1): number | undefined => {
  const s = String(v).trim();
  if (/^(bigger|larger|plus grand|أكبر|كبر)/i.test(s)) return Math.min(1.8, now * 1.25);
  if (/^(smaller|plus petit|أصغر|صغر)/i.test(s)) return Math.max(0.5, now * 0.8);
  const n = Number(s.replace("%", "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? (n > 5 ? n / 100 : n) : undefined;
};
const inks = (spec: Spec) => ({ background: spec.cover ? undefined : spec.background, text: spec.text_color, title: spec.title_color, size: spec.text_size });

export interface SlideArgs {
  path?: string; slide?: number; action?: string; remove?: string[] | string; replacements?: Array<{ find: string; replace: string }>;
  [field: string]: unknown;
}
export async function edit_slide(args: SlideArgs): Promise<ToolOutput> {
  const { edit_powerpoint } = await import("./officeEdit.ts");
  let deck = await openDeck(String(args.path ?? ""));
  const total = deck.refs.length;
  let n = Math.round(Number(args.slide));
  if (!(n >= 1 && n <= total)) return { text: `ERROR: slide ${args.slide ?? "?"} does not exist: give slide, from 1 to ${total} (1 = the title slide)` };
  const out = targetOf(deck.path), action = String(args.action ?? "change").toLowerCase();
  const notes: string[] = [];
  const colour = (v: unknown, name: string) => { const c = hexColor(v); if (!c) notes.push(`${name} not understood: ${v}`); return c; };

  if (/delete|remove|supprim|حذف/.test(action)) {
    if (total < 2) return { text: "ERROR: this is the only slide of the presentation: it cannot be deleted" };
    const r = await edit_powerpoint({ path: rel(deck.path), delete_slides: [n] });
    if (r.text.startsWith("ERROR")) return r;
    await renumber(rel(out));
    return { text: `Slide ${n} deleted: ${rel(out)} has ${total - 1} slides.`, links: [out] };
  }

  const drop = new Set([args.remove].flat().filter(Boolean).flatMap((x) => String(x).split(/[,\s]+/)).map((x) => ({ picture: "image", photo: "image", points: "bullets", text: "bullets" })[x.toLowerCase()] ?? x.toLowerCase()));
  const given = Object.fromEntries(FIELDS.concat("table_from").filter((k) => !empty(args[k])).map((k) => [k, args[k]])) as Record<string, any>;
  if (/^keep\b/i.test(String(given.image ?? ""))) delete given.image;
  const swaps = (Array.isArray(args.replacements) ? args.replacements : []).filter((r) => r?.find);
  const adding = /add|new|insert|after|ajout|جديد|أضف/.test(action);
  if (!adding && !Object.keys(given).length && !drop.size && !swaps.length) return { text: "ERROR: nothing to change was given: title, bullets, chart, table, image, layout, colours…, remove, or replacements" };

  if (adding) {
    if (!given.title && !given.bullets && !given.chart && !given.table && !given.table_from && !given.image) return { text: "ERROR: give what the new slide holds: title and bullets, chart, table or image" };
    const r = await edit_powerpoint({ path: rel(deck.path), duplicate_slides: [{ slide: n, position: n + 1 }] });
    if (r.text.startsWith("ERROR")) return r;
    deck = await openDeck(rel(out));
    n++;
  }

  const old = await slideSpecOf(deck, adding ? n - 1 : n);
  // The slide of someone else keeps its own design when only words or the picture change.
  const others = !deck.ours && !adding;
  if (others) {
    const words = { ...given };
    const list = [...swaps];
    if (words.title && old.title && !Object.keys(words).some((k) => k !== "title" && k !== "image" && k !== "subtitle" && k !== "notes")) list.push({ find: old.title, replace: String(words.title) }), delete words.title;
    if (words.subtitle && old.subtitle && Object.keys(words).every((k) => k === "subtitle" || k === "image")) list.push({ find: old.subtitle, replace: String(words.subtitle) }), delete words.subtitle;
    const image = words.image; delete words.image;
    const only = [...drop].every((k) => k === "image");
    if (!Object.keys(words).length && only) {
      const r = await edit_powerpoint({
        path: rel(deck.path), ...(list.length ? { replacements: list.map((x) => ({ ...x, slide: n })) } : {}),
        ...(image ? { add_images: [{ slide: n, image: String(image), replace: Boolean(old.picture) }] } : {}), ...(drop.has("image") && !image ? { remove_images: [n] } : {}),
      });
      return r;
    }
  }
  // Only colours: the slide of the user keeps its own arrangement.
  const paints = ["background", "title_color", "text_color"];
  if (others && !drop.size && !swaps.length && Object.keys(given).every((k) => paints.includes(k))) {
    const c = Object.fromEntries(paints.map((k) => [k, given[k] ? colour(given[k], k) : undefined]));
    if (!Object.values(c).some(Boolean)) return { text: `ERROR: ${notes.join("; ")}` };
    const f = deck.refs[n - 1].file, was = await read(deck.zip, f), xml = painted(was, c);
    deck.zip.file(f, xml);
    save(out, await deck.zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
    store(xml, { ...old, ...Object.fromEntries(Object.entries(c).filter(([, v]) => v)) });
    return { text: `Slide ${n} changed in ${rel(out)}: new colours, the same arrangement.${notes.length ? `\nNOTE: ${notes.join("; ")}` : ""}`, links: [out] };
  }
  const swap = (v: any): any => (typeof v === "string" ? swaps.reduce((s, r) => s.split(String(r.find)).join(String(r.replace ?? "")), v) : Array.isArray(v) ? v.map(swap) : v);
  let spec: Spec = adding
    ? { title: "", bullets: [], label: old.label, theme: old.theme, accent: old.accent, background: old.cover ? undefined : old.background, title_color: old.cover ? undefined : old.title_color, text_color: old.text_color, text_size: old.text_size }
    : JSON.parse(JSON.stringify(old));
  if (swaps.length) {
    const b = JSON.stringify(spec);
    spec = { ...spec, title: swap(spec.title), subtitle: swap(spec.subtitle), label: swap(spec.label), bullets: swap(spec.bullets), ...(spec.table ? { table: { columns: swap(spec.table.columns), rows: spec.table.rows.map(swap) } } : {}), ...(spec.chart ? { chart: { ...spec.chart, data: spec.chart.data.map((d) => ({ ...d, label: swap(d.label) })) } } : {}) };
    if (b === JSON.stringify(spec) && !Object.keys(given).length && !drop.size) return { text: `ERROR: "${swaps[0].find}" is not on slide ${n}. Its content: ${JSON.stringify(forModel(old)).slice(0, 900)}` };
  }
  for (const k of drop) if (k === "image") delete spec.picture; else if (k === "bullets") spec.bullets = []; else delete (spec as any)[k];
  for (const k of ["accent", "background", "title_color", "text_color"] as const) if (given[k]) { const c = colour(given[k], k); if (c) spec[k] = c; delete given[k]; }
  if (given.text_size) (spec.text_size = sizeOf(given.text_size, spec.text_size) ?? spec.text_size), delete given.text_size;
  // "Make it a pie": the same numbers.
  if (given.chart && !Array.isArray(given.chart) && empty(given.chart.data ?? given.chart.values)) {
    if (!spec.chart) return { text: "ERROR: the chart has no numbers: give chart.data = [{label, value}]" };
    given.chart = { ...spec.chart, type: given.chart.type ?? given.chart.kind ?? spec.chart.type };
  }
  // New content chooses its own layout again.
  if (["bullets", "chart", "table", "table_from", "image"].some((k) => given[k]) && !given.layout) delete spec.layout;
  if (given.table_from) delete spec.table;
  const { picture: _p, ...rest } = spec;
  const d = await slidePage({ ...rest, ...given } as any, notes, given.image ? undefined : pictureOf(spec));
  if (given.image && !d.img) return { text: `ERROR: the picture was not put, the slide is unchanged: ${notes.join("; ")}` };
  if (given.chart && !d.chart) return { text: "ERROR: the chart has no usable numbers, the slide is unchanged: chart.data = [{label, value}]" };
  if (spec.cover && (d.chart || d.table)) delete spec.cover;
  const next = specOf(d, { ...(spec.cover ? { cover: true } : {}), theme: spec.theme, accent: spec.accent, background: spec.background, title_color: spec.title_color, text_color: spec.text_color, text_size: spec.text_size });
  if (!next.picture) delete next.picture;

  // The look of the presentation: Nabih's, or the colours of the user's own file.
  const sizeTag = /<p:sldSz\b[^>]*>/.exec(await read(deck.zip, "ppt/presentation.xml"))?.[0] ?? "";
  const cx = Number(attr(sizeTag, "cx")) || 12192000, cy = Number(attr(sizeTag, "cy")) || 6858000;
  const width = deck.ours && Math.abs(cx / cy - 16 / 9) < 0.01 ? undefined : (7.5 * cx) / cy;
  let look;
  if (deck.ours) look = lookOf(spec.theme ?? "green", spec.cover && spec.background ? spec.background : spec.accent, inks(spec));
  else {
    const { deckOf } = await import("./pptxView.ts");
    const own = (await deckOf(deck.path === out || !adding ? deck.path : out, () => "")).looks[n - 1];
    look = { ...lookOf("green", spec.accent ?? own?.accent, { ...inks(spec), background: spec.background ?? own?.back }), plain: true };
    if (!spec.text_color && !spec.background && own?.ink) look.ink = own.ink.toUpperCase();
  }
  const rtl = AR.test(JSON.stringify([next.title, next.bullets, next.table, next.chart, next.subtitle])) || (!/\p{L}/u.test(next.title + next.bullets.join("")) && AR.test(JSON.stringify(old)));
  const pages = deck.refs.length - 1;
  const buf = await deckBuffer({ title: d.title, subtitle: d.subtitle ?? "", slides: [d], look, rtl, label: d.label, only: next.cover ? "cover" : "page", at: Math.max(1, n - 1), total: pages, width });
  const ref = deck.refs[n - 1], was = await read(deck.zip, ref.file);
  notes.push(...(await splice(deck.zip, ref, buf, { ours: deck.ours, scale: cy / 6858000, notes: given.notes ? String(given.notes) : undefined })));
  if (!deck.ours && spec.background) deck.zip.file(ref.file, (await read(deck.zip, ref.file)).replace(/(<p:cSld\b[^>]*>)/, `$1<p:bg><p:bgPr><a:solidFill><a:srgbClr val="${spec.background.replace("#", "").toUpperCase()}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`));
  const xml = await read(deck.zip, ref.file);
  if (xml === was && !adding) return { text: `ERROR: slide ${n} would be exactly as it is: give what must be different` };
  save(out, await deck.zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  store(xml, next);
  if (adding) await renumber(rel(out));
  const has = [next.bullets.length && `${next.bullets.length} point(s)`, next.chart && `${next.chart.type} chart of ${next.chart.data.length} values`, next.table && `table of ${next.table.rows.length} rows`, next.picture && "picture"].filter(Boolean).join(", ");
  return { text: `Slide ${n} ${adding ? "added" : "changed"} in ${rel(out)}: "${next.title}"${has ? ` (${has})` : ""}. The other slides are as before.${notes.length ? `\nNOTE: ${notes.join("; ")}` : ""}`, links: [out] };
}

/** The design of a presentation: one of ours can take another. */
export async function designOf(file: string): Promise<{ ours: boolean; theme?: string }> {
  const d = await openDeck(file);
  return { ours: d.ours, ...(d.ours ? { theme: (await slideSpecOf(d, 1)).theme ?? "green" } : {}) };
}
/** Every slide drawn again in another design: the same words, figures, pictures and notes, without the model. */
export async function restyle(file: string, theme: string): Promise<{ path: string; slides: number; again: number }> {
  let again = 0, slides = 0, out = "";
  await versioned(file, async () => {
    const deck = await openDeck(file);
    if (!deck.ours) throw new Error("this presentation was not made by Nabih: its own design stays");
    out = targetOf(deck.path);
    slides = deck.refs.length;
    const specs = await Promise.all(deck.refs.map((_r, i) => slideSpecOf(deck, i + 1))), rtl = AR.test(JSON.stringify(specs.map((s) => [s.title, s.bullets, s.table, s.chart, s.subtitle])));
    const shared = new Map<string, string>(), made: Array<[string, Spec]> = [];
    for (const [i, ref] of deck.refs.entries()) {
      // A slide changed in PowerPoint: what it holds is read from the file.
      if (!recall(await read(deck.zip, ref.file))) again++;
      const { accent: _a, background: _b, title_color: _t, text_color: _c, ...kept } = specs[i], spec: Spec = { ...kept, theme }, { picture: _p, theme: _h, text_size: _s, cover, ...words } = spec;
      const buf = await deckBuffer({ title: spec.title, subtitle: spec.subtitle ?? "", slides: [{ ...words, img: pictureOf(spec) }], look: lookOf(theme, undefined, inks(spec)), rtl, label: spec.label, only: cover ? "cover" : "page", at: Math.max(1, i), total: slides - 1 });
      await splice(deck.zip, ref, buf, { ours: true, scale: 1, shared });
      made.push([ref.file, spec]);
    }
    save(out, await deck.zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
    for (const [f, spec] of made) store(await read(deck.zip, f), spec);
  });
  return { path: rel(out), slides, again };
}

/** The page and its words in other colours. Words on a coloured shape keep theirs. */
function painted(xml: string, c: { background?: string; title_color?: string; text_color?: string }): string {
  const hex = (v: string) => v.replace("#", "").toUpperCase(), fill = (v: string) => `<a:solidFill><a:srgbClr val="${hex(v)}"/></a:solidFill>`;
  const ink = c.background ? `#${lookOf("green", undefined, { background: c.background }).ink}` : undefined;
  if (c.background) xml = xml.replace(/<p:bg>[\s\S]*?<\/p:bg>/, "").replace(/(<p:cSld\b[^>]*>)/, `$1<p:bg><p:bgPr>${fill(c.background)}<a:effectLst/></p:bgPr></p:bg>`);
  return xml.replace(/<p:sp>[\s\S]*?<\/p:sp>|<p:sp [\s\S]*?<\/p:sp>/g, (sp) => {
    const box = /<p:spPr\b[\s\S]*?(?:<\/p:spPr>|\/>)/.exec(sp)?.[0].replace(/<a:ln\b[\s\S]*?<\/a:ln>/g, "") ?? "";
    const filled = /<a:(solid|grad|patt|blip)Fill/.test(box) || (/<a:fillRef idx="[1-9]/.test(sp) && !/<a:noFill/.test(box));
    const color = (/<p:ph\b[^>]*type="(title|ctrTitle)"/.test(sp) ? c.title_color : c.text_color) ?? (filled ? undefined : ink);
    if (!color) return sp;
    return sp.replace(/<a:rPr\b([^>]*?)\/>/g, `<a:rPr$1>${fill(color)}</a:rPr>`)
      .replace(/(<a:rPr\b[^>]*[^/]>|<a:rPr>)([\s\S]*?)<\/a:rPr>/g, (_m, open, inner) => {
        const ln = /^\s*<a:ln\b[\s\S]*?(?:<\/a:ln>|\/>)/.exec(inner)?.[0] ?? "";
        return `${open}${ln}${fill(color)}${inner.slice(ln.length).replace(/^\s*<a:(solidFill|gradFill|pattFill)\b[\s\S]*?<\/a:\1>|^\s*<a:noFill\/>/, "")}</a:rPr>`;
      })
      .replace(/<a:r>\s*(?=<a:t)/g, `<a:r><a:rPr>${fill(color)}</a:rPr>`);
  });
}

/** "3 / 5" on the pages, after a slide came or went. */
async function renumber(file: string): Promise<void> {
  const d = await openDeck(file);
  if (!d.ours) return;
  let changed = false;
  for (const [i, r] of d.refs.entries()) {
    const xml = await read(d.zip, r.file), next = xml.replace(/(<a:t>)\d+ \/ \d+(<\/a:t>)/, `$1${i} / ${d.refs.length - 1}$2`)
      .replace(/(<a:t>)\d\d(<\/a:t>)(?=[\s\S]{0,4000}?<a:t>[→←]<\/a:t>)/, `$1${String(i).padStart(2, "0")}$2`);
    if (next !== xml) (d.zip.file(r.file, next), moveSpec(xml, next), (changed = true));
  }
  if (changed) save(d.path, await d.zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
}
