/**
 * Work on photos, on this computer: take the background off, make a small picture larger and sharper, crop, turn, resize, light and colours.
 * Grain, blur, colours, an object erased: restore.ts.
 * Background: ISNet (Apache-2.0), downloaded the first time. Larger: Real-ESRGAN general (BSD-3), in data/vendor.
 */
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { DATA_DIR, OUT, STATE, rel, safeName } from "./config.ts";
import { findImage } from "./files.ts";
import { hexColor } from "./colors.ts";
import { svgToPng } from "./render.ts";
import { type Restore, restore } from "./restore.ts";

const CUT = { url: "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx", sha: "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a", size: 178_648_008 };
const cutFile = () => process.env.NABIH_CUTOUT_MODEL || path.join(STATE, "models", "isnet-general-use.onnx");
const draw = async () => (await import("@napi-rs/canvas")) as any;
type Canvas = any;

const open = new Map<string, { s: Promise<any>; close: NodeJS.Timeout }>();
/** A model stays ready for two minutes, then gives its memory back to the language model. */
export async function session(file: string): Promise<{ ort: any; s: any }> {
  const ort = ((m) => m.default ?? m)((await import("onnxruntime-node")) as any);
  const was = open.get(file);
  if (was) clearTimeout(was.close);
  const s = was?.s ?? ort.InferenceSession.create(file, { enableCpuMemArena: false, logSeverityLevel: 3 });
  const close = setTimeout(() => { open.delete(file); void s.then((x: any) => x.release?.()).catch(() => {}); }, 120_000);
  close.unref();
  open.set(file, { s, close });
  s.catch(() => open.delete(file));
  return { ort, s: await s };
}

let coming: Promise<string> | null = null;
function cutModel(say: (s: string) => void, signal?: AbortSignal): Promise<string> {
  const p = cutFile();
  if (fs.existsSync(p)) return Promise.resolve(p);
  return (coming ??= (async () => {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    const tmp = `${p}.part`, hash = crypto.createHash("sha256");
    try {
      const r = await fetch(CUT.url, { signal }).catch(() => null);
      if (!r?.ok || !r.body) throw new Error("taking the background off needs a file of 179 MB, downloaded once: connect to the internet and try again");
      const out = fs.createWriteStream(tmp);
      let got = 0, told = -10;
      for await (const part of r.body as any) {
        hash.update(part);
        if (!out.write(part)) await new Promise<void>((ok) => out.once("drain", () => ok()));
        got += part.length;
        const pct = Math.floor((got / CUT.size) * 100);
        if (pct >= told + 5) say(`downloading the background remover (first time only): ${(told = pct)}%`);
      }
      await new Promise<void>((ok, no) => out.end((e: any) => (e ? no(e) : ok())));
      if (hash.digest("hex") !== CUT.sha) throw new Error("the background remover was not downloaded correctly: try again");
      fs.renameSync(tmp, p);
      return p;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  })().finally(() => (coming = null)));
}

/** The picture without its background (transparent). */
async function cutOut(c: Canvas, say: (s: string) => void, signal?: AbortSignal): Promise<Canvas> {
  const { createCanvas } = await draw(), file = await cutModel(say, signal);
  say("taking the background off");
  const { ort, s } = await session(file), N = 1024, small = createCanvas(N, N), x = small.getContext("2d");
  x.drawImage(c, 0, 0, N, N);
  const d = x.getImageData(0, 0, N, N).data, f = new Float32Array(3 * N * N);
  for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) f[k * N * N + i] = d[i * 4 + k] / 255 - 0.5;
  const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, N, N]) }, [s.outputNames[0]]))[s.outputNames[0]].data as Float32Array;
  let lo = Infinity, hi = -Infinity, kept = 0;
  for (let i = 0; i < N * N; i++) (lo = Math.min(lo, out[i])), (hi = Math.max(hi, out[i]));
  const q = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    // Nearly nothing is nothing, nearly all is all: no veil around the subject.
    const a = Math.min(1, Math.max(0, ((out[i] - lo) / (hi - lo || 1) - 0.06) / 0.88));
    q.data[i * 4 + 3] = a * 255;
    kept += a;
  }
  if (hi < 0.3 || kept / (N * N) < 0.004) throw new Error("no clear subject was found in this picture: its background cannot be taken off");
  x.putImageData(q, 0, 0);
  const r = createCanvas(c.width, c.height), y = r.getContext("2d");
  y.imageSmoothingQuality = "high";
  y.drawImage(small, 0, 0, c.width, c.height);
  y.globalCompositeOperation = "source-in";
  y.drawImage(c, 0, 0);
  return r;
}

/** Four times larger, piece by piece so that a large photo does not fill the memory. */
async function larger(c: Canvas, say: (s: string) => void, signal?: AbortSignal): Promise<Canvas> {
  const { createCanvas } = await draw(), { ort, s } = await session(path.join(DATA_DIR, "vendor", "enlarge.onnx"));
  const W = c.width, H = c.height, STEP = 256, PAD = 12, out = createCanvas(W * 4, H * 4), o = out.getContext("2d"), src = c.getContext("2d");
  const all = Math.ceil(W / STEP) * Math.ceil(H / STEP), whole = src.getImageData(0, 0, W, H).data;
  let n = 0, clear = false;
  for (let i = 3; i < whole.length && !clear; i += 4) clear = whole[i] < 250;
  for (let y = 0; y < H; y += STEP) for (let x = 0; x < W; x += STEP) {
    if (signal?.aborted) throw new Error("stopped");
    if (all > 2) say(`making the picture larger: ${Math.round((n++ / all) * 100)}%`);
    const x0 = Math.max(0, x - PAD), y0 = Math.max(0, y - PAD), w = Math.min(W, x + STEP + PAD) - x0, h = Math.min(H, y + STEP + PAD) - y0, f = new Float32Array(3 * w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const at = ((y0 + j) * W + x0 + i) * 4; for (let k = 0; k < 3; k++) f[(k * h + j) * w + i] = whole[at + k] / 255; }
    const r = (await s.run({ input: new ort.Tensor("float32", f, [1, 3, h, w]) })).output.data as Float32Array, w4 = w * 4, h4 = h * 4;
    const t = createCanvas(w4, h4), q = t.getContext("2d"), px = q.createImageData(w4, h4);
    for (let i = 0; i < w4 * h4; i++) { for (let k = 0; k < 3; k++) px.data[i * 4 + k] = r[k * w4 * h4 + i] * 255; px.data[i * 4 + 3] = 255; }
    q.putImageData(px, 0, 0);
    const ox = (x - x0) * 4, oy = (y - y0) * 4, pw = Math.min(STEP, W - x) * 4, ph = Math.min(STEP, H - y) * 4;
    o.drawImage(t, ox, oy, pw, ph, x * 4, y * 4, pw, ph);
  }
  if (clear) {
    // What was transparent stays so.
    o.globalCompositeOperation = "destination-in";
    o.imageSmoothingQuality = "high";
    o.drawImage(c, 0, 0, W * 4, H * 4);
  }
  return out;
}

export interface EditPicture extends Restore {
  image?: string; images?: string[]; remove_background?: boolean; background?: string; enlarge?: number; crop?: string; width?: number; height?: number; rotate?: number; flip?: string;
  brightness?: number; contrast?: number; grayscale?: boolean; format?: string; file_name?: string;
}
const RATIO: Record<string, number> = { square: 1, id: 35 / 45, passport: 35 / 45, portrait: 3 / 4, landscape: 4 / 3, wide: 16 / 9 };

export async function editPicture(a: EditPicture, say: (s: string) => void = () => {}, signal?: AbortSignal): Promise<{ text: string; links?: string[] }> {
  const names = [...(Array.isArray(a.images) ? a.images : []), ...(a.image ? [a.image] : [])].map(String);
  if (!names.length) return { text: "ERROR: image is missing: give the path of the picture" };
  const backdrop = a.background && !/^(none|transparent)$/i.test(a.background) ? hexColor(a.background) : undefined;
  if (a.background && !backdrop && !/^(none|transparent)$/i.test(a.background)) return { text: `ERROR: "${a.background}" is not a colour (white, #1F6B5B, ...). For another picture behind, use remove_background, then place both on a slide or a page.` };
  const cut = a.remove_background || Boolean(a.background);
  const mend = Boolean(a.denoise || a.deblur || a.colorize || a.erase?.length);
  if (!cut && !mend && !a.enlarge && !a.crop && !a.width && !a.height && !a.rotate && !a.flip && !a.brightness && !a.contrast && !a.grayscale && !a.format) return { text: "ERROR: say what to do: erase, denoise, deblur, colorize, remove_background, background, enlarge, crop, width, height, rotate, flip, brightness, contrast, grayscale or format" };
  const { createCanvas, loadImage } = await draw(), done: string[] = [], lines: string[] = [];
  fs.mkdirSync(OUT, { recursive: true });
  for (const [n, name] of names.slice(0, 60).entries()) try {
    if (signal?.aborted) throw new Error("stopped");
    const found = findImage(name);
    if (!found) throw new Error("this picture was not found");
    const tell = (s: string) => say(names.length > 1 ? `${n + 1}/${names.length} ${s}` : s);
    let raw = fs.readFileSync(found.path);
    if (/\.svg$/i.test(found.path)) raw = Buffer.from((await svgToPng(raw.toString("utf-8")))!.png);
    const img = await loadImage(raw), k = Math.min(1, 6000 / Math.max(img.width, img.height));
    let c: Canvas = createCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    const from = `${img.width}×${img.height}`;
    const redraw = (w: number, h: number, f: (x: any) => void) => {
      const d = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))), x = d.getContext("2d");
      x.imageSmoothingQuality = "high";
      f(x);
      c = d;
    };
    if (mend) await restore(c, createCanvas, a, tell, signal);
    if (a.rotate) {
      const t = (Number(a.rotate) * Math.PI) / 180, old = c, w = Math.abs(Math.cos(t)) * c.width + Math.abs(Math.sin(t)) * c.height, h = Math.abs(Math.sin(t)) * c.width + Math.abs(Math.cos(t)) * c.height;
      redraw(w, h, (x) => (x.translate(w / 2, h / 2), x.rotate(t), x.drawImage(old, -old.width / 2, -old.height / 2)));
    }
    if (a.flip) { const old = c, v = /vert|up|down/i.test(a.flip); redraw(c.width, c.height, (x) => (x.translate(v ? 0 : old.width, v ? old.height : 0), x.scale(v ? 1 : -1, v ? -1 : 1), x.drawImage(old, 0, 0))); }
    if (cut) c = await cutOut(c, tell, signal);
    if (a.crop) {
      const old = c, spec = String(a.crop).trim().toLowerCase(), four = spec.match(/-?\d+(?:\.\d+)?%?/g) ?? [];
      const two = /^(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)$/.exec(spec), ratio = RATIO[spec] ?? (two ? Number(two[1]) / Number(two[2]) : 0);
      let x = 0, y = 0, w = c.width, h = c.height, head = NaN;
      if (/^(subject|auto|trim)$/.test(spec) || (ratio && cut)) {
        // Around what is left when the background is gone.
        const d = c.getContext("2d").getImageData(0, 0, w, h).data;
        let l = w, r = 0, t = h, b = 0;
        for (let j = 0; j < h; j += 2) for (let i = 0; i < w; i += 2) if (d[(j * w + i) * 4 + 3] > 60) (l = Math.min(l, i)), (r = Math.max(r, i)), (t = Math.min(t, j)), (b = Math.max(b, j));
        if (r > l && b > t) {
          const m = Math.round(Math.max(r - l, b - t) * 0.05);
          // The head is the top of the subject: a portrait is centred on it.
          let sum = 0, many = 0;
          for (let j = t; j < t + (b - t) * 0.28; j += 2) for (let i = l; i < r; i += 2) if (d[(j * w + i) * 4 + 3] > 60) (sum += i), many++;
          head = many ? sum / many : NaN;
          (x = Math.max(0, l - m)), (y = Math.max(0, t - m)), (w = Math.min(old.width, r + m) - x), (h = Math.min(old.height, b + m) - y);
        }
      } else if (!ratio && four.length === 4) {
        const v = four.map((s, i) => (s.endsWith("%") ? (parseFloat(s) / 100) * (i % 2 ? h : w) : parseFloat(s)));
        (x = Math.max(0, v[0])), (y = Math.max(0, v[1])), (w = Math.min(old.width - x, v[2])), (h = Math.min(old.height - y, v[3]));
        if (w < 1 || h < 1) throw new Error(`crop is outside the picture (${old.width}×${old.height})`);
      } else if (!ratio) throw new Error('crop is "square", "id" (identity photo), "portrait", "landscape", "wide", "16:9", "subject", or "left, top, width, height"');
      if (ratio) {
        // The top is kept: that is where the face is.
        const nw = Math.min(w, h * ratio), nh = nw / ratio;
        x = ratio <= 1 && head === head ? Math.min(Math.max(x, head - nw / 2), x + w - nw) : x + (w - nw) / 2;
        (y += h > w ? Math.min((h - nh) * 0.12, h - nh) : (h - nh) / 2), (w = nw), (h = nh);
      }
      redraw(w, h, (g) => g.drawImage(old, x, y, w, h, 0, 0, Math.round(w), Math.round(h)));
    }
    if (a.enlarge && Number(a.enlarge) > 1) {
      const by = Math.min(4, Number(a.enlarge));
      if (c.width * c.height > 3_200_000) throw new Error(`the picture is already large (${c.width}×${c.height}): there is nothing to gain`);
      const old = (tell("making the picture larger"), await larger(c, tell, signal));
      if (by === 4) c = old; else redraw((old.width * by) / 4, (old.height * by) / 4, (x) => x.drawImage(old, 0, 0, Math.round((old.width * by) / 4), Math.round((old.height * by) / 4)));
    }
    const W = Number(a.width) || 0, H = Number(a.height) || 0;
    if (W > 0 || H > 0) {
      const old = c, w = Math.min(8000, W || (old.width * H) / old.height), h = Math.min(8000, H || (old.height * W) / old.width), z = Math.max(w / old.width, h / old.height);
      // Both sides given: filled without stretching the people in it.
      redraw(w, h, (x) => x.drawImage(old, (w - old.width * z) / 2, (h - old.height * z) / 2, old.width * z, old.height * z));
    }
    if (a.brightness || a.contrast || a.grayscale) {
      const x = c.getContext("2d"), d = x.getImageData(0, 0, c.width, c.height), p = d.data, b = Math.max(-100, Math.min(100, Number(a.brightness) || 0)) * 1.4, v = Math.max(-100, Math.min(100, Number(a.contrast) || 0)) * 1.6, m = (259 * (v + 255)) / (255 * (259 - v));
      for (let i = 0; i < p.length; i += 4) {
        const g = a.grayscale ? p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114 : 0;
        for (let q = 0; q < 3; q++) p[i + q] = m * ((a.grayscale ? g : p[i + q]) + b - 128) + 128;
      }
      x.putImageData(d, 0, 0);
    }
    const was = /\.jpe?g$/i.test(found.path), clear = cut && !backdrop, ext = !clear && /jpe?g/i.test(a.format ?? "") ? "jpg" : /webp/i.test(a.format ?? "") ? "webp" : clear || !was || /png/i.test(a.format ?? "") ? "png" : "jpg";
    if (backdrop || ext === "jpg") { const old = c; redraw(c.width, c.height, (x) => ((x.fillStyle = backdrop ?? "#ffffff"), x.fillRect(0, 0, old.width, old.height), x.drawImage(old, 0, 0))); }
    const base = a.file_name && names.length === 1 ? path.parse(safeName(a.file_name)).name : `${path.parse(found.path).name}${cut ? (backdrop ? "_background" : "_cutout") : a.enlarge ? "_large" : a.colorize ? "_colour" : a.erase?.length ? "_erased" : a.denoise || a.deblur ? "_clear" : "_edited"}`;
    let to = path.join(OUT, safeName(`${base}.${ext}`));
    // The picture it comes from is never written over.
    for (let i = 2; fs.existsSync(to); i++) to = path.join(OUT, safeName(`${base}_${i}.${ext}`));
    fs.writeFileSync(to, await c.encode(ext === "jpg" ? "jpeg" : ext, ext === "jpg" || ext === "webp" ? 92 : undefined));
    done.push(to);
    lines.push(`${rel(to)} (${from} → ${c.width}×${c.height}${clear ? ", transparent background" : ""})`);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    if (m === "stopped" || signal?.aborted) throw e;
    lines.push(`${done.length || names.length > 1 ? "" : "ERROR: "}${name}: ${m}`);
  }
  return { text: `${done.length ? `${done.length} picture(s) made; the original is unchanged:\n` : names.length > 1 ? "ERROR:\n" : ""}${lines.join("\n")}`, links: done };
}
