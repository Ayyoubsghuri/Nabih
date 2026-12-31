/**
 * The voice of the conversations: Supertonic 3 (Supertone Inc.; code MIT, model OpenRAIL-M), on the processor.
 * It speaks faster than one listens and leaves the graphics card to the language model. One model for all the languages.
 */
import fs from "node:fs";
import path from "node:path";
import { STATE } from "./config.ts";
import { fetchFiles, type Wanted } from "./downloads.ts";

const REPO = "https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323";
const file = (name: string, size: number, sha256: string): Wanted => ({ url: `${REPO}/${name}`, name: path.basename(name), size, sha256 });
const FILES = [
  file("onnx/tts.json", 8253, "42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09"),
  file("onnx/unicode_indexer.json", 277676, "9bf7346e43883a81f8645c81224f786d43c5b57f3641f6e7671a7d6c493cb24f"),
  file("voice_styles/M1.json", 291748, "e35604687f5d23694b8e91593a93eec0e4eca6c0b02bb8ed69139ab2ea6b0a5b"),
  file("onnx/duration_predictor.onnx", 3700147, "c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db"),
  file("onnx/text_encoder.onnx", 36416150, "c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff"),
  file("onnx/vocoder.onnx", 101424195, "085de76dd8e8d5836d6ca66826601f615939218f90e519f70ee8a36ed2a4c4ba"),
  file("onnx/vector_estimator.onnx", 256534781, "883ac868ea0275ef0e991524dc64f16b3c0376efd7c320af6b53f5b780d7c61c"),
];
const dir = () => process.env.NABIH_QUICK_VOICE_DIR || path.join(STATE, "models", "supertonic-3");
export const quickVoiceHere = () => FILES.every((f) => fs.statSync(path.join(dir(), f.name), { throwIfNoEntry: false })?.size === f.size);

let coming: Promise<void> | null = null, percent = 0;
/** Fetched once; every one who waits for it is told how far it is. */
export async function fetchQuickVoice(say: (s: string) => void = () => {}) {
  if (quickVoiceHere()) return;
  coming ??= fetchFiles(FILES, dir(), "the voice", (p) => (percent = p)).finally(() => (coming = null));
  const tell = () => say(`getting my voice, one time (400 MB): ${percent} %`);
  tell();
  const timer = setInterval(tell, 1000);
  try { await coming; } finally { clearInterval(timer); }
}

interface Voice { ort: any; duration: any; text: any; steps: any; sound: any; index: number[]; rate: number; chunk: number; dim: number; ttl: any; dp: any }
let open: Promise<Voice> | null = null, idle: NodeJS.Timeout | undefined, busy = 0;
/** Ready until five minutes after the last sentence: then its memory is given back. */
export function openQuickVoice(): Promise<Voice> {
  rest();
  const p = (open ??= (async () => {
    const ort = ((m) => m.default ?? m)((await import("onnxruntime-node")) as any), at = (n: string) => path.join(dir(), n), json = (n: string) => JSON.parse(fs.readFileSync(at(n), "utf-8"));
    const [duration, text, steps, sound] = await Promise.all(["duration_predictor", "text_encoder", "vector_estimator", "vocoder"].map((n) => ort.InferenceSession.create(at(`${n}.onnx`), { logSeverityLevel: 3 })));
    const conf = json("tts.json"), style = json("M1.json"), of = (s: any) => new ort.Tensor("float32", Float32Array.from(s.data.flat(Infinity)), s.dims);
    return { ort, duration, text, steps, sound, index: json("unicode_indexer.json"), rate: conf.ae.sample_rate, chunk: conf.ae.base_chunk_size * conf.ttl.chunk_compress_factor, dim: conf.ttl.latent_dim * conf.ttl.chunk_compress_factor, ttl: of(style.style_ttl), dp: of(style.style_dp) };
  })());
  p.catch(() => open === p && (open = null));
  return p;
}
function rest() {
  clearTimeout(idle);
  idle = setTimeout(() => {
    if (busy) return rest();
    const was = open;
    open = null;
    void was?.then((v) => Promise.all([v.duration, v.text, v.steps, v.sound].map((s) => s.release?.()))).catch(() => {});
  }, 5 * 60_000);
  idle.unref();
}

const LANGS = new Set(["en", "ko", "ja", "ar", "bg", "cs", "da", "de", "el", "es", "et", "fi", "fr", "hi", "hr", "hu", "id", "it", "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi"]);
/** As the model was taught to read: plain signs, a stop at the end. */
export function readable(text: string): string {
  const t = text.normalize("NFKD").replace(/\p{Extended_Pictographic}|[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufe0f]/gu, "").replace(/[–‑—]/g, "-").replace(/[“”«»]/g, '"').replace(/[‘’´`]/g, "'").replace(/[_[\]|/#→←\\]/g, " ").replace(/@/g, " at ")
    .replace(/\s+/g, " ").replace(/ ([,.!?;:])/g, "$1").trim();
  return /[.!?;:,'")\]}…؟،؛]$/.test(t) ? t : `${t}.`;
}
/** Sentences of at most about 200 letters, the first one alone: it is heard at once. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const s of text.split(/(?<=[.!?؟؛…])\s+|\n+/).flatMap((x) => (x.length <= 200 ? [x] : x.split(/(?<=[،,:])\s+/))).flatMap((x) => (x.length <= 240 ? [x] : x.match(/\S(?:.{0,198}\S)?(?=\s|$)/g) ?? [x])).map((x) => x.trim()).filter((x) => /[\p{L}\p{N}]/u.test(x))) {
    if (out.length > 1 && out.at(-1)!.length + s.length < 200) out[out.length - 1] += ` ${s}`;
    else out.push(s);
  }
  return out;
}
const STEPS = 8, SPEED = 1.05;
async function sayOne(v: Voice, text: string, lang: string): Promise<Float32Array> {
  const { ort } = v, f = (d: Float32Array, dims: number[]) => new ort.Tensor("float32", d, dims);
  const ids = Array.from(`<${lang}>${readable(text)}</${lang}>`, (c) => v.index[c.charCodeAt(0)] ?? -1).filter((n) => n >= 0), n = ids.length;
  const text_ids = new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, n]), text_mask = f(new Float32Array(n).fill(1), [1, 1, n]);
  const seconds = Number((await v.duration.run({ text_ids, style_dp: v.dp, text_mask })).duration.data[0]) / SPEED;
  const { text_emb } = await v.text.run({ text_ids, style_ttl: v.ttl, text_mask });
  const samples = Math.floor(seconds * v.rate), long = Math.max(1, Math.ceil(samples / v.chunk)), dims = [1, v.dim, long];
  let latent = f(Float32Array.from({ length: v.dim * long }, () => Math.sqrt(-2 * Math.log(Math.max(1e-10, Math.random()))) * Math.cos(2 * Math.PI * Math.random())), dims);
  const latent_mask = f(new Float32Array(long).fill(1), [1, 1, long]), total_step = f(Float32Array.of(STEPS), [1]);
  for (let i = 0; i < STEPS; i++) latent = f((await v.steps.run({ noisy_latent: latent, text_emb, style_ttl: v.ttl, text_mask, latent_mask, total_step, current_step: f(Float32Array.of(i), [1]) })).denoised_latent.data, dims);
  return ((await v.sound.run({ latent })).wav_tts.data as Float32Array).subarray(0, samples);
}

/** Each sentence as 16 bits of sound, as soon as it is said. */
export async function quickSay(text: string, lang: string, piece: (rate: number, pcm: Buffer) => void, signal?: AbortSignal) {
  if (!LANGS.has(lang)) throw new Error(`this voice does not speak "${lang}"`);
  busy++;
  try {
    const v = await openQuickVoice();
    for (const s of sentences(text)) {
      if (signal?.aborted) return;
      const w = await sayOne(v, s, lang), gap = Math.round(v.rate * 0.25), pcm = Buffer.alloc((w.length + gap) * 2);
      let top = 0;
      for (let i = 0; i < w.length; i++) { const x = Math.max(-1, Math.min(1, w[i])); top = Math.max(top, Math.abs(x)); pcm.writeInt16LE(Math.round(x * 32767), i * 2); }
      if (!(top > 0.01)) throw new Error("the voice made no sound");
      piece(v.rate, pcm);
    }
  } finally {
    busy--;
    rest();
  }
}
