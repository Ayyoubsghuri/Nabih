/**
 * Photos and sound put right, on this computer: grain and blur away, an old photo in colours, an object erased; the voice of a
 * recording without the noise around it, the voice and the music of a song in two files.
 * How each model is used comes from NextGenUp (Ripon Chandra Malo, MIT, https://github.com/riponcm/nextgenUp), written again here for
 * Node. Each model is downloaded the first time it is needed: SCUNet, DDColor, LaMa (Apache-2.0), NAFNet, DeepFilterNet 3, and
 * Demucs (Meta, MIT; converted by StemSplit) in place of the voice model of NextGenUp, whose licence is not written anywhere.
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { STATE } from "./config.ts";
import { type Wanted, fetchFiles } from "./downloads.ts";
import { session } from "./editPicture.ts";

type Say = (s: string) => void;
const HF = "https://huggingface.co";
const MODELS: Record<string, { what: string; files: Wanted[] }> = {
  grain: { what: "the tool against grain (77 MB)", files: [
    { url: `${HF}/Heliosoph/scunet-onnx/resolve/6d11417ee2fbcc73783c502a238ac115097754fe/scunet_color_real_psnr.onnx`, name: "scunet_color_real_psnr.onnx", size: 3798678, sha256: "231be201ab413dbc999d7951caa9844846b93a12a40a41e037d6b5888ed4e88c" },
    { url: `${HF}/Heliosoph/scunet-onnx/resolve/6d11417ee2fbcc73783c502a238ac115097754fe/scunet_color_real_psnr.onnx.data`, name: "scunet_color_real_psnr.onnx.data", size: 73138176, sha256: "98825ea1210b641c71e5f052f582c70c49fd44b35387ebe2c034268c17df3feb" }] },
  blur: { what: "the tool against blur (92 MB)", files: [{ url: `${HF}/opencv/deblurring_nafnet/resolve/f1f255116cdb628a311d2b5749871189a4639d84/deblurring_nafnet_2025may.onnx`, name: "nafnet_deblur.onnx", size: 91736251, sha256: "07263f416febecce10193dd648e950b22e397cf521eedab1a114ef77b2bc9587" }] },
  colours: { what: "the tool that colours old photos (135 MB)", files: [{ url: `${HF}/edgetools/ddcolor/resolve/4755ae9f1f7a35a9e7693b96c2a88f3432cb6ab0/ddcolor-tiny-fp16.onnx`, name: "ddcolor_tiny.onnx", size: 135444402, sha256: "2653da00dc15e54a45e5200b61dbf82ee9ceaf56b02bb9b9657569ac775e82e6" }] },
  erase: { what: "the eraser (208 MB)", files: [{ url: `${HF}/Carve/LaMa-ONNX/resolve/c3c0c9e468934d62e79c329e35d82dd09ff8c444/lama_fp32.onnx`, name: "lama.onnx", size: 208044816, sha256: "1faef5301d78db7dda502fe59966957ec4b79dd64e16f03ed96913c7a4eb68d6" }] },
  song: { what: "the tool that takes voice and music apart (166 MB)", files: [{ url: `${HF}/StemSplitio/htdemucs-ft-vocals-onnx/resolve/2ef0d757d3e226d0da85fb8c71514f464fcabdd0/htdemucs_ft_vocals_fp16weights.onnx`, name: "demucs_vocals.onnx", size: 165612636, sha256: "0cbe651f535415c9d26a7bb614f7d322dd5a080fa0298f2e50f478030a994dce" }] },
  noise: { what: "the tool against noise (8 MB)", files: [{ url: "https://raw.githubusercontent.com/Rikorose/DeepFilterNet/v0.5.6/models/DeepFilterNet3_onnx.tar.gz", name: "DeepFilterNet3_onnx.tar.gz", size: 7983136, sha256: "c94d91f70911001c946e0fabb4aa9adc37045f45a03b56008cb0c8244cb63616" }] },
};
const HOME = () => process.env.NABIH_RESTORE_DIR || path.join(STATE, "models", "restore");
async function model(key: string, say: Say): Promise<string> {
  const m = MODELS[key], dir = HOME();
  let told = -10;
  await fetchFiles(m.files, dir, m.what, (pct) => { if (pct >= told + 5) say(`downloading ${m.what}, first time only: ${(told = pct)}%`); });
  return path.join(dir, m.files[0].name);
}
const stopIf = (signal?: AbortSignal) => { if (signal?.aborted) throw new Error("stopped"); };

// ------------------------------------------------------------------ photos
/** The colours of a picture, 0 to 1, three values for each point. */
interface Rgb { w: number; h: number; p: Float32Array }
const get = (d: { data: Uint8ClampedArray; width: number; height: number }): Rgb => {
  const p = new Float32Array(d.width * d.height * 3);
  for (let i = 0, j = 0; i < d.data.length; i += 4, j += 3) (p[j] = d.data[i] / 255), (p[j + 1] = d.data[i + 1] / 255), (p[j + 2] = d.data[i + 2] / 255);
  return { w: d.width, h: d.height, p };
};
/** What was transparent stays so: only the colours are written. */
const put = (d: { data: Uint8ClampedArray }, p: Float32Array) => { for (let i = 0, j = 0; i < d.data.length; i += 4, j += 3) (d.data[i] = p[j] * 255), (d.data[i + 1] = p[j + 1] * 255), (d.data[i + 2] = p[j + 2] * 255); };
const N = 512;
/** Both cleaners take pieces of 512 points: the 32 around each one are only looked at, so that no seam is seen. */
async function pieces(key: "grain" | "blur", a: Rgb, say: Say, signal?: AbortSignal): Promise<Float32Array> {
  const { ort, s } = await session(await model(key, say)), PAD = 32, CORE = N - 2 * PAD, out = new Float32Array(a.p.length), doing = key === "grain" ? "taking the grain away" : "taking the blur away";
  const W = Math.max(N, a.w), H = Math.max(N, a.h), all = Math.ceil(W / CORE) * Math.ceil(H / CORE);
  // A picture smaller than a piece goes on as in a mirror.
  const back = (i: number, n: number) => { if (n === 1) return 0; const m = i % (2 * n - 2); return m < n ? m : 2 * n - 2 - m; };
  let n = 0;
  for (let sy = 0; sy < H; sy += CORE) for (let sx = 0; sx < W; sx += CORE) {
    stopIf(signal);
    say(all > 1 ? `${doing}: ${Math.round((n++ / all) * 100)}%` : doing);
    const y0 = Math.max(0, Math.min(sy - PAD, H - N)), x0 = Math.max(0, Math.min(sx - PAD, W - N)), f = new Float32Array(3 * N * N);
    for (let y = 0; y < N; y++) { const from = back(y0 + y, a.h) * a.w; for (let x = 0; x < N; x++) { const at = (from + back(x0 + x, a.w)) * 3; for (let k = 0; k < 3; k++) f[(k * N + y) * N + x] = a.p[at + k]; } }
    const r = (await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, N, N]) }))[s.outputNames[0]].data as Float32Array;
    for (let y = sy; y < Math.min(sy + CORE, a.h); y++) for (let x = sx; x < Math.min(sx + CORE, a.w); x++) for (let k = 0; k < 3; k++) out[(y * a.w + x) * 3 + k] = Math.min(1, Math.max(0, r[(k * N + y - y0) * N + x - x0]));
  }
  return out;
}

// CIE Lab, white D65: L is the light of a point, a and b its colour.
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), gam = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(0, v) ** (1 / 2.4) - 0.055);
const lightOf = (r: number, g: number, b: number) => { const y = 0.212671 * lin(r) + 0.71516 * lin(g) + 0.072169 * lin(b); return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y; };
function fromLab(L: number, a: number, b: number, out: Float32Array, at: number) {
  const fy = (L + 16) / 116, inv = (t: number) => (t > 0.206893 ? t ** 3 : (t - 16 / 116) / 7.787), y = L > 7.9996 ? fy ** 3 : L / 903.3, x = 0.950456 * inv(fy + a / 500), z = 1.088754 * inv(fy - b / 200);
  out[at] = Math.min(1, Math.max(0, gam(3.240479 * x - 1.53715 * y - 0.498535 * z)));
  out[at + 1] = Math.min(1, Math.max(0, gam(-0.969256 * x + 1.875991 * y + 0.041556 * z)));
  out[at + 2] = Math.min(1, Math.max(0, gam(0.055648 * x - 0.204043 * y + 1.057311 * z)));
}
/** The value between the points, for a plane of another size. */
function at(p: Float32Array, off: number, w: number, h: number, x: number, y: number) {
  const X = Math.min(w - 1, Math.max(0, x)), Y = Math.min(h - 1, Math.max(0, y)), x0 = Math.floor(X), y0 = Math.floor(Y), x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1), u = X - x0, v = Y - y0;
  return (p[off + y0 * w + x0] * (1 - u) + p[off + y0 * w + x1] * u) * (1 - v) + (p[off + y1 * w + x0] * (1 - u) + p[off + y1 * w + x1] * u) * v;
}
/** The light of each point stays; only colours are added. `small`: the same picture, 512 by 512. */
async function coloured(a: Rgb, small: Rgb, say: Say): Promise<Float32Array> {
  const { ort, s } = await session(await model("colours", say)), f = new Float32Array(3 * N * N), one = new Float32Array(3), out = new Float32Array(a.p.length);
  say("adding colours");
  for (let i = 0; i < N * N; i++) { fromLab(lightOf(small.p[i * 3], small.p[i * 3 + 1], small.p[i * 3 + 2]), 0, 0, one, 0); for (let k = 0; k < 3; k++) f[k * N * N + i] = one[k]; }
  const r = (await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, N, N]) }))[s.outputNames[0]].data as Float32Array;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const i = (y * a.w + x) * 3, X = ((x + 0.5) * N) / a.w - 0.5, Y = ((y + 0.5) * N) / a.h - 0.5;
    fromLab(lightOf(a.p[i], a.p[i + 1], a.p[i + 2]), at(r, 0, N, N, X, Y), at(r, N * N, N, N, X, Y), out, i);
  }
  return out;
}

export interface Restore { denoise?: boolean; deblur?: boolean; colorize?: boolean; erase?: string | string[] }
/** "left, top, width, height", in points or in % of the picture. */
export function boxes(erase: unknown, w: number, h: number): Array<{ x: number; y: number; w: number; h: number }> {
  const list = (Array.isArray(erase) && erase.every((e) => typeof e === "number") ? [erase.join(",")] : Array.isArray(erase) ? erase : [erase]).filter(Boolean).flatMap((e) => (Array.isArray(e) ? [e.join(",")] : String(e).split(";")));
  return list.map((e) => {
    const v = String(e).match(/-?\d+(?:\.\d+)?\s*%?/g) ?? [], all = /%/.test(String(e));
    if (v.length !== 4) throw new Error('erase is where the object is: "left, top, width, height" in % of the picture, e.g. "62%, 40%, 15%, 30%". Look at the picture first (look_at_image)');
    const [x, y, bw, bh] = v.map((t, i) => (all ? (parseFloat(t) / 100) * (i % 2 ? h : w) : parseFloat(t)));
    const l = Math.max(0, Math.min(x, w)), t = Math.max(0, Math.min(y, h)), r = Math.min(w, x + bw), b = Math.min(h, y + bh);
    if (r - l < 1 || b - t < 1) throw new Error(`"${e}" is outside the picture (${w}×${h})`);
    if ((r - l) * (b - t) > 0.6 * w * h) throw new Error(`"${e}" is most of the picture: give only the place of the object`);
    return { x: l, y: t, w: r - l, h: b - t };
  });
}
/** One object at a time, with what is around it: the picture keeps its full sharpness elsewhere. */
async function erased(c: any, make: (w: number, h: number) => any, where: ReturnType<typeof boxes>, say: Say, signal?: AbortSignal) {
  const { ort, s } = await session(await model("erase", say)), g = c.getContext("2d");
  for (const [i, b] of where.entries()) {
    stopIf(signal);
    say(where.length > 1 ? `erasing ${i + 1}/${where.length}` : "erasing");
    const m = Math.max(4, Math.max(b.w, b.h) * 0.04), side = Math.max(256, Math.max(b.w, b.h) * 2.4), sw = Math.min(c.width, side), sh = Math.min(c.height, side);
    const x0 = Math.min(Math.max(0, b.x + b.w / 2 - sw / 2), c.width - sw), y0 = Math.min(Math.max(0, b.y + b.h / 2 - sh / 2), c.height - sh);
    const t = make(N, N), q = t.getContext("2d");
    q.imageSmoothingQuality = "high";
    q.drawImage(c, x0, y0, sw, sh, 0, 0, N, N);
    const a = get(q.getImageData(0, 0, N, N)), f = new Float32Array(3 * N * N), k = new Float32Array(N * N);
    const L = ((b.x - m - x0) * N) / sw, T = ((b.y - m - y0) * N) / sh, R = ((b.x + b.w + m - x0) * N) / sw, B = ((b.y + b.h + m - y0) * N) / sh;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const j = y * N + x; k[j] = x >= L && x <= R && y >= T && y <= B ? 1 : 0; for (let z = 0; z < 3; z++) f[z * N * N + j] = a.p[j * 3 + z]; }
    const r = (await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 3, N, N]), [s.inputNames[1]]: new ort.Tensor("float32", k, [1, 1, N, N]) }))[s.outputNames[0]].data as Float32Array;
    // The new piece fades into the picture over a few points.
    const d = q.createImageData(N, N), soft = 5;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const j = y * N + x, edge = Math.min(x0 > 0 || L > 0 ? x - L + soft : soft, R - x + soft, T > 0 ? y - T + soft : soft, B - y + soft);
      for (let z = 0; z < 3; z++) d.data[j * 4 + z] = r[z * N * N + j];
      d.data[j * 4 + 3] = Math.min(1, Math.max(0, edge / soft)) * 255;
    }
    q.putImageData(d, 0, 0);
    g.imageSmoothingQuality = "high";
    g.drawImage(t, 0, 0, N, N, x0, y0, sw, sh);
  }
}
/** Works on the canvas itself. First what must go, then grain, blur and colours. */
export async function restore(c: any, make: (w: number, h: number) => any, a: Restore, say: Say, signal?: AbortSignal) {
  const g = c.getContext("2d");
  if (a.erase) await erased(c, make, boxes(a.erase, c.width, c.height), say, signal);
  for (const key of [a.denoise && "grain", a.deblur && "blur", a.colorize && "colours"].filter(Boolean) as string[]) {
    stopIf(signal);
    const d = g.getImageData(0, 0, c.width, c.height);
    if (key === "colours") {
      const t = make(N, N), q = t.getContext("2d");
      q.imageSmoothingQuality = "high";
      q.drawImage(c, 0, 0, N, N);
      put(d, await coloured(get(d), get(q.getImageData(0, 0, N, N)), say));
    } else put(d, await pieces(key as "grain" | "blur", get(d), say, signal));
    g.putImageData(d, 0, 0);
  }
}

// ------------------------------------------------------------------ sound
/** Fourier transform of n points (n = 2, 3 and 5 multiplied), forward; in place in re and im. */
export function fourier(n: number) {
  const cos = Float64Array.from({ length: n }, (_, i) => Math.cos((2 * Math.PI * i) / n)), sin = Float64Array.from({ length: n }, (_, i) => -Math.sin((2 * Math.PI * i) / n));
  const by: number[] = [];
  for (let m = n; m > 1; ) { const p = [4, 2, 3, 5].find((q) => m % q === 0)!; by.push(p); m /= p; }
  let A: Float64Array = new Float64Array(n), B: Float64Array = new Float64Array(n);
  return (re: Float64Array, im: Float64Array) => {
    let r = re, i = im, m = n, s = 1;
    for (const p of by) {
      const q = m / p, step = n / m;
      for (let j = 0; j < q; j++) for (let k = 0; k < p; k++) {
        const w = j * k * step, wr = cos[w], wi = sin[w];
        for (let t = 0; t < s; t++) {
          let x = 0, y = 0;
          for (let l = 0; l < p; l++) { const u = ((l * k) % p) * (n / p), f = t + s * (j + q * l), c = cos[u], d = sin[u]; x += r[f] * c - i[f] * d; y += r[f] * d + i[f] * c; }
          const o = t + s * (p * j + k);
          A[o] = x * wr - y * wi;
          B[o] = x * wi + y * wr;
        }
      }
      [r, A] = [A, r];
      [i, B] = [B, i];
      (m = q), (s *= p);
    }
    if (r !== re) { re.set(r); im.set(i); A = r; B = i; }
  };
}
/** Piece after piece from one raw file into others (32 bits, `ch` voices side by side), with a cross-fade: a long recording never fills the memory. */
async function throughFile(from: string, to: string[], ch: number, size: number, overlap: number, work: (x: Float32Array[], n: number) => Promise<Float32Array[][]>, progress: (share: number) => void, signal?: AbortSignal) {
  const total = Math.floor(fs.statSync(from).size / 4 / ch), step = size - overlap, inp = fs.openSync(from, "r"), outs = to.map((f) => fs.openSync(f, "w"));
  const kept = to.map(() => Array.from({ length: ch }, () => new Float32Array(overlap)));
  try {
    for (let pos = 0; pos < total; pos += step) {
      stopIf(signal);
      const n = Math.min(size, total - pos), raw = new Float32Array(n * ch), last = pos + size >= total;
      fs.readSync(inp, new Uint8Array(raw.buffer), 0, n * ch * 4, pos * ch * 4);
      const x = Array.from({ length: ch }, (_, c) => { const v = new Float32Array(size); for (let i = 0; i < n; i++) v[i] = raw[i * ch + c]; return v; });
      const made = await work(x, n), send = last ? n : step;
      made.forEach((voices, k) => {
        const o = new Float32Array(send * ch);
        voices.forEach((v, c) => {
          if (pos) for (let i = 0; i < Math.min(overlap, n); i++) { const u = i / overlap; v[i] = v[i] * u + kept[k][c][i] * (1 - u); }
          for (let i = 0; i < send; i++) o[i * ch + c] = v[i];
          if (!last) kept[k][c].set(v.subarray(step, size));
        });
        fs.writeSync(outs[k], new Uint8Array(o.buffer));
      });
      progress(Math.min(1, (pos + n) / total));
      if (last) break;
    }
  } finally {
    fs.closeSync(inp);
    outs.forEach((o) => fs.closeSync(o));
  }
}

export const SONG_RATE = 44100, SPEECH_RATE = 48000;
/** The voice of a song, and the rest of it. from: stereo, 44.1 kHz, 32 bits. The model hears 7.8 seconds at a time. */
export async function voiceAndMusic(from: string, voice: string, music: string, say: Say, signal?: AbortSignal) {
  const { ort, s } = await session(await model("song", say)), SIZE = 343980, VOICE = 3;
  await throughFile(from, [voice, music], 2, SIZE, SIZE / 4, async ([l, r]) => {
    const f = new Float32Array(2 * SIZE);
    f.set(l), f.set(r, SIZE);
    const v = (await s.run({ [s.inputNames[0]]: new ort.Tensor("float32", f, [1, 2, SIZE]) }))[s.outputNames[0]].data as Float32Array;
    const L = v.slice(2 * VOICE * SIZE, (2 * VOICE + 1) * SIZE), R = v.slice((2 * VOICE + 1) * SIZE, (2 * VOICE + 2) * SIZE);
    return [[L, R], [l.map((x, i) => x - L[i]), r.map((x, i) => x - R[i])]];
  }, (x) => say(`taking voice and music apart: ${Math.round(x * 100)}%`), signal);
}

/** The three parts of DeepFilterNet, taken out of the archive it comes in. */
async function filterNet(say: Say) {
  const tar = await model("noise", say), names = ["enc", "erb_dec", "df_dec"], files = names.map((n) => path.join(HOME(), `dfn3_${n}.onnx`));
  if (files.some((f) => !fs.existsSync(f))) {
    const b = zlib.gunzipSync(fs.readFileSync(tar));
    for (let p = 0; p + 512 <= b.length && b[p]; ) {
      const name = b.toString("latin1", p, p + 100).replace(/\0.*$/s, ""), size = parseInt(b.toString("latin1", p + 124, p + 136), 8) || 0, i = names.findIndex((n) => name.endsWith(`/${n}.onnx`));
      if (i >= 0) fs.writeFileSync(`${files[i]}.part`, b.subarray(p + 512, p + 512 + size)), fs.renameSync(`${files[i]}.part`, files[i]);
      p += 512 + Math.ceil(size / 512) * 512;
    }
  }
  return Promise.all(files.map((f) => session(f)));
}
/** Speech without the noise around it. from: one voice, 48 kHz, 32 bits. */
export async function withoutNoise(from: string, to: string, say: Say, signal?: AbortSignal) {
  const [enc, erb, dfd] = await filterNet(say), ort = enc.ort, F = 960, HOP = 480, B = 32, D = 96, ORDER = 5, AHEAD = 2, BINS = F / 2 + 1, WN = 1 / ((F * F) / (2 * HOP)), fft = fourier(F);
  const win = Float64Array.from({ length: F }, (_, i) => Math.sin(0.5 * Math.PI * Math.sin((0.5 * Math.PI * (i + 0.5)) / (F / 2)) ** 2));
  // Which band of hearing each frequency belongs to.
  const toErb = (f: number) => 9.265 * Math.log(1 + f / (24.7 * 9.265)), fromErb = (e: number) => 24.7 * 9.265 * (Math.exp(e / 9.265) - 1), top = toErb(SPEECH_RATE / 2), widths: number[] = [];
  for (let i = 1, before = 0, over = 0; i <= B; i++) {
    const end = Math.round(fromErb((i * top) / B) / (SPEECH_RATE / F));
    let n = end - before - over;
    over = n < 2 ? 2 - n : 0;
    widths.push((n = Math.max(2, n)));
    before = end;
  }
  widths[B - 1] += 1;
  widths[B - 1] -= Math.max(0, widths.reduce((a, b) => a + b, 0) - BINS);
  const band = new Int32Array(BINS);
  for (let b = 0, p = 0; b < B; b++) for (let i = 0; i < widths[b]; i++) band[p++] = b;
  const re = new Float64Array(F), im = new Float64Array(F);
  await throughFile(from, [to], 1, 60 * SPEECH_RATE, SPEECH_RATE, async ([sound], n) => {
    const x = new Float64Array(HOP + n + F + AHEAD * HOP), fr = Math.floor((x.length - F) / HOP) + 1;
    for (let i = 0; i < n; i++) x[HOP + i] = sound[i];
    const Sr = new Float32Array(fr * BINS), Si = new Float32Array(fr * BINS), fe = new Float32Array(fr * B), fs2 = new Float32Array(2 * fr * D);
    const mean = Float64Array.from({ length: B }, (_, b) => -60 - (30 * b) / (B - 1)), unit = Float64Array.from({ length: D }, (_, k) => 1e-3 - (9e-4 * k) / (D - 1));
    for (let t = 0; t < fr; t++) {
      for (let i = 0; i < F; i++) (re[i] = x[t * HOP + i] * win[i]), (im[i] = 0);
      fft(re, im);
      const power = new Float64Array(B);
      for (let k = 0; k < BINS; k++) { const a = (Sr[t * BINS + k] = re[k] * WN), b = (Si[t * BINS + k] = im[k] * WN); power[band[k]] += (a * a + b * b) / widths[band[k]]; }
      for (let b = 0; b < B; b++) { const db = 10 * Math.log10(power[b] + 1e-10); mean[b] = 0.99 * mean[b] + 0.01 * db; fe[t * B + b] = (db - mean[b]) / 40; }
      for (let k = 0; k < D; k++) { const a = Sr[t * BINS + k], b = Si[t * BINS + k]; unit[k] = 0.99 * unit[k] + 0.01 * Math.hypot(a, b); const q = Math.sqrt(unit[k]); (fs2[t * D + k] = a / q), (fs2[(fr + t) * D + k] = b / q); }
    }
    const e = await enc.s.run({ feat_erb: new ort.Tensor("float32", fe, [1, 1, fr, B]), feat_spec: new ort.Tensor("float32", fs2, [1, 2, fr, D]) });
    const pick = (net: any) => Object.fromEntries(net.inputNames.map((k: string) => [k, e[k]]));
    const mask = (await erb.s.run(pick(erb.s)))[erb.s.outputNames[0]].data as Float32Array, coefs = (await dfd.s.run(pick(dfd.s)))[dfd.s.outputNames[0]].data as Float32Array, snr = e.lsnr.data as Float32Array;
    const y = new Float64Array(x.length);
    for (let t = 0; t < fr; t++) {
      const u = Math.min(t + AHEAD, fr - 1), db = snr[u];
      re.fill(0), im.fill(0);
      // Only noise: silence. Already clean: as it is. Between: each band by its share, and the low voice built again from its neighbours in time.
      if (db >= -10) for (let k = 0; k < BINS; k++) {
        let a = Sr[t * BINS + k], b = Si[t * BINS + k];
        if (db <= 30) {
          if (k < D && db <= 20) {
            a = b = 0;
            for (let o = 0; o < ORDER; o++) { const z = t + o - AHEAD; if (z < 0 || z >= fr) continue; const c = (u * D + k) * ORDER * 2 + o * 2, p = Sr[z * BINS + k], q = Si[z * BINS + k]; (a += coefs[c] * p - coefs[c + 1] * q), (b += coefs[c] * q + coefs[c + 1] * p); }
          } else { const g = mask[u * B + band[k]]; (a *= g), (b *= g); }
        }
        (re[k] = a), (im[k] = k && k < F / 2 ? -b : 0);
        if (k && k < F / 2) (re[F - k] = a), (im[F - k] = b);
      }
      fft(re, im);
      for (let i = 0; i < F; i++) y[t * HOP + i] += re[i] * win[i];
    }
    const out = new Float32Array(sound.length);
    for (let i = 0; i < n; i++) out[i] = y[HOP + i];
    return [[out]];
  }, (p) => say(`taking the noise away: ${Math.round(p * 100)}%`), signal);
}
