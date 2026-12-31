/**
 * Speech to text for Arabic, Moroccan Darija mixed with French, French, English, Spanish… The models run on the graphics
 * card when it can (gpu.ts), else on the processor, by llama.cpp's llama-server, which is shipped with the desktop app (bin/llama): fihrIA-ASR 1.7B (fihriaLab, Apache 2.0),
 * quick, for voice notes; Voxtral Mini 4B Realtime (Mistral AI, Apache 2.0), more exact
 * and slower, for recordings: its Arabic version for Arabic, the general one for French, English, Spanish and the others.
 * The same engine speaks Arabic, with VoxCPM2. Each is downloaded once into the work folder; nothing leaves the computer.
 */
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { OLLAMA_HOST, ROOT, STATE } from "./config.ts";
import { heldByLlama, stopLlama } from "./llama.ts";
import { fetchFiles } from "./downloads.ts";
import { patientPost } from "./post.ts";
import { type Card, cardLoad, findCard, isReal, judge, pace, setLast, tryCard, verdict, wantsCard } from "./gpu.ts";

interface Model { name: string; dir: string; repo: string; files: Array<{ name: string; from?: string; size: number; sha256: string }> }
/** Voice notes: small and quick (1.6 GB), about four times faster than the speech. */
const FIHRIA: Model = {
  name: "the Darija speech model",
  dir: process.env.NABIH_SPEECH_DIR || path.join(STATE, "models", "fihria-asr-1.7b"),
  repo: "https://huggingface.co/fihriaLab/fihrIA-ASR-1.7B-GGUF/resolve/954aa95cfc17651e02970357950528c01bfc7fb6",
  files: [
    { name: "fihria-asr-1.7b-Q4_K_M.gguf", size: 999944608, sha256: "f7cd488acee8dc3379bf51dedae0e698a7388b44d94e3b327ed22fd839b3850e" },
    { name: "mmproj-fihria-asr-1.7b-BF16.gguf", size: 641773952, sha256: "63be5803069b43c290e03b78833e81c2343c75cde5969c6370b826a3341fd65a" },
  ],
};
/** Recordings in Arabic and its dialects, also mixed with French: Voxtral Mini 4B Realtime Arabic (3.2 GB). */
const VOXTRAL_ARABIC: Model = {
  name: "the Arabic speech model (Voxtral)",
  dir: process.env.NABIH_VOXTRAL_DIR || path.join(STATE, "models", "voxtral-mini-4b-realtime-arabic"),
  repo: "https://huggingface.co/mradermacher/Voxtral-Mini-4B-Realtime-Arabic-GGUF/resolve/694b18c018d7e103f9019e03c56fd6b6c259e61c",
  files: [
    { name: "voxtral-arabic-Q4_K_M.gguf", from: "Voxtral-Mini-4B-Realtime-Arabic.Q4_K_M.gguf", size: 2150213504, sha256: "8c8277e5fb87bba86c63f8563a3d3d45f093d53b5cd6be507221bb9a7c08b529" },
    { name: "voxtral-arabic-mmproj-Q8_0.gguf", from: "Voxtral-Mini-4B-Realtime-Arabic.mmproj-Q8_0.gguf", size: 1063756192, sha256: "b22cf8ef38d6be603ecffb8f4b8b2d125af8bb6cd4f9142c0f1fc0bb30b7eca9" },
  ],
};
/** Recordings in French, English, Spanish and the other languages: Voxtral Mini 4B Realtime (3.6 GB). */
const VOXTRAL: Model = {
  name: "the speech model (Voxtral)",
  dir: process.env.NABIH_VOXTRAL_ALL_DIR || path.join(STATE, "models", "voxtral-mini-4b-realtime"),
  repo: "https://huggingface.co/ggml-org/Voxtral-Mini-4B-Realtime-2602-GGUF/resolve/0b0f7ac97a2bc290053ec2339b70227c59ae6386",
  files: [
    { name: "voxtral-Q4_K_M.gguf", from: "Voxtral-Mini-4B-Realtime-2602-Q4_K_M.gguf", size: 2551244000, sha256: "aa7a91fd78a896562642c61950887ec18c999425ab064bfc5ca9e64f8f5b29be" },
    { name: "voxtral-mmproj-Q8_0.gguf", from: "mmproj-Voxtral-Mini-4B-Realtime-2602-Q8_0.gguf", size: 1063756032, sha256: "f28ae3e40f2b610c1c39b5c936ae854b73d0fc487518c6f69b76c22dbcea9ee3" },
  ],
};
/** Speaks Arabic: VoxCPM2 (OpenBMB, Apache 2.0; 3.6 GB), with the voice of a short clip. */
const SPEAKER: Model = {
  name: "the Arabic voice",
  dir: process.env.NABIH_VOICE_DIR || path.join(STATE, "models", "voxcpm2"),
  repo: "https://huggingface.co/ggml-org/VoxCPM2-GGUF/resolve/7ea3060b0878d56dc14325b24daadd18de7a943c",
  files: [
    { name: "VoxCPM2-Q8_0.gguf", size: 1565764064, sha256: "b09cd3afab454f23922632fd474aa0d5d667e128e8bf36e81e77ec7e71fac64b" },
    { name: "mmproj-VoxCPM2-BF16.gguf", size: 2007741504, sha256: "2d0be367461d11e12a8544487491936a8f1d61d70d5313bb25dd50a4693be2ee" },
  ],
};
/** Reads the pieces of a scanned page, text and tables: PaddleOCR-VL 1.8 (PaddlePaddle, Apache 2.0; 1.8 GB). */
const SCANNER: Model = {
  name: "the reader of scans (PaddleOCR-VL 1.8)",
  dir: process.env.NABIH_SCAN_DIR || path.join(STATE, "models", "paddleocr-vl-1.8"),
  repo: "https://huggingface.co/PaddlePaddle/PaddleOCR-VL-1.8-GGUF/resolve/160d75aebaf1c56c6bd3b8b195e14d2a2b9b52a2",
  files: [
    { name: "PaddleOCR-VL-1.8-GGUF.gguf", size: 935768736, sha256: "01583c92c074f87c87b6b79f40097848fdc79c752eb312dd77dfed4af61414ac" },
    { name: "PaddleOCR-VL-1.8-GGUF-mmproj.gguf", size: 881770560, sha256: "7562bdda11508e21e988791409a01b2e65a7e7dd97d8ecd5baec475ec76ab567" },
  ],
};
/** Can Arabic be spoken here, and is the model there already? */
export const arabicVoice = () => ({ possible: Boolean(llamaServer()) && os.totalmem() > 7e9, here: SPEAKER.files.every((f) => fs.existsSync(path.join(SPEAKER.dir, f.name)) && fs.statSync(path.join(SPEAKER.dir, f.name)).size === f.size) });
const MODELS = { fihria: FIHRIA, arabic: VOXTRAL_ARABIC, voxtral: VOXTRAL };
/** It needs about 5 GB of memory. */
export const voxtralFits = () => os.totalmem() > 11e9;
const RATE = 16000;
const IDLE_MS = 5 * 60_000; // the memory (about 2.5 GB) is given back when nobody speaks

export function llamaServer(): string | null {
  const exe = process.platform === "win32" ? "llama-server.exe" : "llama-server";
  return [process.env.NABIH_LLAMA_SERVER, path.join(ROOT, "bin", "llama", exe)].find((p) => p && fs.existsSync(p)) ?? null;
}

// ---------------------------------------------------------------- model files
const ready = new Map<Model, Promise<void>>();
/** One download at a time, whoever asks. */
function ensureModel(m: Model, onStatus: (s: string) => void) {
  let p = ready.get(m), shown = -5;
  const gb = (m.files.reduce((n, f) => n + f.size, 0) / 1e9).toFixed(1);
  if (!p) ready.set(m, (p = fetchFiles(m.files.map((f) => ({ name: f.name, size: f.size, sha256: f.sha256, url: `${m.repo}/${f.from ?? f.name}` })), m.dir, m.name, (pct) => {
    if (pct < shown + 5) return;
    shown = pct;
    onStatus(`downloading ${m.name} (${gb} GB, first time only): ${pct}%`);
  }, () => onStatus("checking the model…")).then(() => {}).finally(() => ready.delete(m))));
  return p;
}

// ---------------------------------------------------------------- engine
interface Engine { proc: ChildProcess; url: string; key: string; card: Card | null; slots: number }
let engine: Promise<Engine> | null = null;
/** The model it runs: one at a time, for the memory. */
let loaded: Model | null = null;
let idle: NodeJS.Timeout | undefined;
let busy = 0;
/** A card that failed since Nabih was opened is left alone, until it is turned on again. */
const failed = new Set<string>();
export const forgetFailed = () => failed.clear();

/** Done when its memory is given back; the next engine waits for it. */
let ending: Promise<void> = Promise.resolve();
function stop() {
  const e = engine;
  engine = null;
  return (ending = (async () => {
    const x = await e?.catch(() => null);
    if (x) await end(x.proc);
  })());
}
function end(proc: ChildProcess) {
  if (proc.exitCode !== null || proc.signalCode !== null) return Promise.resolve();
  return new Promise<void>((ok) => {
    const limit = setTimeout(ok, 5000);
    proc.once("exit", () => (clearTimeout(limit), ok()));
    proc.kill();
  });
}
const freePort = () =>
  new Promise<number>((ok, no) => {
    const s = net.createServer().once("error", no);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => ok(port));
    });
  });

/**
 * PaddleOCR-VL enlarges every picture to 336 × 336 points at least: a small cell of a table takes as long as half a page.
 * What needs to be larger is enlarged by reader.py (larger).
 * The smallest size is written in its file (the engine has no working setting for it): there it is made smaller, once.
 */
const SMALLEST = 14112;
function smallPieces(file: string) {
  try {
    const f = fs.openSync(file, "r+");
    try {
      const head = Buffer.alloc(65536), key = Buffer.from("clip.vision.image_min_pixels");
      fs.readSync(f, head, 0, head.length, 0);
      const at = head.indexOf(key) + key.length;
      // 4: a whole number of 32 bits.
      if (at < key.length || head.readUInt32LE(at) !== 4 || ![112896, 56448].includes(head.readUInt32LE(at + 4))) return;
      const n = Buffer.alloc(4);
      n.writeUInt32LE(SMALLEST);
      fs.writeSync(f, n, 0, 4, at + 4);
    } finally {
      fs.closeSync(f);
    }
  } catch { /* it reads as before, only slower */ }
}

/** Pieces of a recording that a card can hear at the same time: up to 4, by the memory it has free. One place more takes about 250 MiB. */
/** Cells of a scanned table that a card reads at the same time: one alone is too small a work for it, and it would wait for the processor. */
const CELLS_AT_ONCE = 4;
const slotsOn = (m: Model, card: Card | null) => (card && m === SCANNER ? CELLS_AT_ONCE : card && m === FIHRIA ? Math.max(1, Math.min(4, 1 + Math.floor((card.free - needs(m)) / 250))) : 1);
async function launch(bin: string, m: Model, card: Card | null, slots = slotsOn(m, card)): Promise<Engine> {
  if (m === SCANNER) smallPieces(path.join(m.dir, m.files[1].name));
  const port = await freePort();
  const key = crypto.randomBytes(16).toString("hex");
  // One core stays free: with all of them, each thread waits for the one that the window or another program took (six times slower).
  const cores = os.cpus().length, threads = Math.max(2, Math.min(8, cores > 4 ? Math.max(3, Math.floor(cores / 2)) : cores - 1));
  const proc = spawn(bin, [
    "-m", path.join(m.dir, m.files[0].name), "--mmproj", path.join(m.dir, m.files[1].name),
    // "--device none": without it, the engine still sends a part of the work to the card.
    "--jinja", "-c", String(m === SCANNER ? 8192 : slots > 1 ? 2048 * slots : 4096), "-np", String(slots), ...(m === SCANNER && slots > 1 ? ["-kvu"] : []), ...(card ? ["--device", card.id, "-ngl", "999"] : ["--device", "none", "-ngl", "0", "--no-mmproj-offload"]), "-t", String(threads), "--host", "127.0.0.1", "--port", String(port),
  ], { cwd: path.dirname(bin), windowsHide: true, stdio: ["ignore", "ignore", "pipe"], env: { ...process.env, LLAMA_API_KEY: key } });
  let log = "";
  proc.stderr?.on("data", (d) => (log = (log + d).slice(-3000)));
  let dead = "";
  proc.once("error", (e) => (dead = e.message));
  proc.once("exit", (code) => {
    dead ||= `stopped (code ${code})`;
    void engine?.then((x) => x.proc === proc && (engine = null)).catch(() => {});
  });
  const kill = () => proc.kill();
  process.once("exit", kill);
  proc.once("exit", () => process.removeListener("exit", kill));
  const url = `http://127.0.0.1:${port}`;
  // A slow disk takes minutes for the 3.6 GB of the Arabic voice.
  for (const end = Date.now() + 90_000 + m.files.reduce((n, f) => n + f.size, 0) / 15_000; Date.now() < end; ) {
    if (dead) throw new Error(`the speech engine did not start: ${dead} ${log.trim().split("\n").slice(-2).join(" ").slice(0, 300)}`);
    if (await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) return { proc, url, key, card, slots };
    await new Promise((ok) => setTimeout(ok, 150));
  }
  proc.kill();
  throw new Error(`the speech engine did not start in time: ${log.trim().split("\n").slice(-3).join(" ").slice(0, 400)}`);
}

// ---------------------------------------------------------------- audio
function wav(samples: Float32Array): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return b;
}

/** Pieces of at most 28 s (or less), cut where the speaker is the quietest; the silent ones are left out (a model invents words there). */
export function pieces(audio: Float32Array, longest = 28): Float32Array[] {
  const MAX = longest * RATE;
  const FRAME = RATE / 20;
  const level = (at: number) => {
    let s = 0;
    for (let i = at; i < Math.min(audio.length, at + FRAME); i++) s += audio[i] * audio[i];
    return Math.sqrt(s / FRAME);
  };
  const out: Float32Array[] = [];
  for (let start = 0; start < audio.length; ) {
    let end = audio.length;
    if (end - start > MAX) {
      let best = Infinity;
      for (let t = start + (longest / 2) * RATE; t + FRAME * 4 <= start + MAX; t += FRAME) {
        const l = level(t) + level(t + FRAME) + level(t + 2 * FRAME);
        if (l <= best) (best = l), (end = Math.round(t + 1.5 * FRAME));
      }
    }
    let loud = 0;
    for (let t = start; t < end; t += FRAME) if (level(t) > 0.006) loud++;
    if (loud >= 3) out.push(audio.subarray(start, end));
    start = end;
  }
  return out;
}

/** "language Darija" is stuck to the first word, which can be a French one ("language DarijaDessine la carte"). */
const LABEL = /^\s*language\s+(?:None|Darija|Arabic|French|English|Spanish|German|Italian|Portuguese|Dutch|Turkish|Persian|Chinese|Cantonese|Japanese|Korean|Russian|Hindi|[A-Z][a-z]+)\s*(?:<asr_text>)?/;

const listen = (e: Engine, audio: Float32Array, stop?: AbortSignal) => hear(e, wav(audio), "wav", audio.length / RATE, stop);
async function hear(e: Engine, sound: Buffer, format: "wav" | "mp3", seconds: number, stop?: AbortSignal): Promise<string> {
  // Not fetch: it gives up after 5 minutes without an answer, and a slow processor needs longer.
  const r = await patientPost(`${e.url}/v1/chat/completions`, JSON.stringify({
    temperature: 0,
    max_tokens: Math.min(512, Math.ceil(40 + seconds * 14)),
    messages: [
      { role: "system", content: "" },
      { role: "user", content: [{ type: "input_audio", input_audio: { data: sound.toString("base64"), format } }] },
    ],
  }), AbortSignal.any([AbortSignal.timeout(Math.round(60_000 + seconds * 15_000)), ...(stop ? [stop] : [])]), { Authorization: `Bearer ${e.key}` });
  if (!r.ok) throw new Error(`the speech engine answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const raw = String(((await r.json()) as any).choices?.[0]?.message?.content ?? "");
  return raw
    .replace(LABEL, "")
    .replace(/<\|?[a-z_]+\|?>/g, "")
    // The same words again and again: noise, not speech.
    .replace(/(\S+(?:\s+\S+){0,5}?)(?:\s+\1){4,}/gu, "$1")
    .replace(/\s+/g, " ").trim();
}

/** Voxtral listens on the live channel of the engine: the sound goes in, the words come back. */
function listenLive(e: Engine, audio: Float32Array): Promise<string> {
  // A silence around it: without it the first word is lost, and the last one, that the model writes half a second later.
  const padded = new Float32Array(audio.length + 1.4 * RATE);
  padded.set(audio, 0.6 * RATE);
  const pcm = wav(padded).subarray(44);
  return new Promise((ok, no) => {
    // Node's WebSocket takes headers; the types only know the browser's.
    const ws = new WebSocket(`${e.url.replace("http", "ws")}/v1/realtime?intent=transcription`, { headers: { Authorization: `Bearer ${e.key}` } } as any);
    const send = (o: unknown) => ws.send(JSON.stringify(o));
    const end = (error: string | null, text = "") => {
      clearTimeout(limit);
      ws.onclose = ws.onerror = ws.onmessage = null;
      ws.close();
      if (error) no(new Error(`the speech engine stopped: ${error}`));
      else ok(text.replace(/<\|?[a-z_]+\|?>/g, "").replace(/(\S+(?:\s+\S+){0,5}?)(?:\s+\1){4,}/gu, "$1").replace(/(\p{L}) (['’]) (?=\p{L})/gu, "$1$2").replace(/\s+/g, " ").trim());
    };
    const limit = setTimeout(() => end("no answer in time"), 60_000 + (audio.length / RATE) * 15_000);
    ws.onerror = () => end("no connection");
    ws.onclose = (x) => end(`closed (${x.code})`);
    ws.onmessage = (x) => {
      const m = JSON.parse(String(x.data));
      if (m.type === "session.created") {
        send({ type: "session.update", session: { type: "transcription", audio: { input: { format: { type: "audio/pcm", rate: RATE }, turn_detection: null } } } });
        for (let i = 0; i < pcm.length; i += 64000) send({ type: "input_audio_buffer.append", audio: pcm.subarray(i, i + 64000).toString("base64") });
        send({ type: "input_audio_buffer.commit" });
      } else if (m.type === "error") end(String(m.error?.message ?? "error").slice(0, 200));
      else if (m.type === "conversation.item.input_audio_transcription.completed") end(null, String(m.transcript ?? ""));
    };
  });
}

/** What is said, piece by piece, with its time in seconds (16 kHz mono, -1 to 1). Null when this computer has no speech engine. */
export async function listenTo(audio: Float32Array, onStatus: (s: string) => void, parts = pieces(audio), which: keyof typeof MODELS = "fihria", anew = false): Promise<Array<{ from: number; to: number; text: string }> | null> {
  const m = MODELS[which];
  if (!llamaServer()) return null;
  const live = m !== FIHRIA, total = parts.reduce((n, p) => n + p.length, 0);
  // What is done stays done when the work goes on elsewhere.
  // Of a long recording it is also kept on the disk: closed in the middle, it goes on from there.
  const long = total / RATE > 60, heard = path.join(STATE, "heard"), nameOf = (p: Float32Array) => path.join(heard, `${crypto.createHash("sha1").update(which).update(new Uint8Array(p.buffer, p.byteOffset, p.byteLength)).digest("hex")}.txt`);
  const texts: Array<string | undefined> = parts.map((p) => { if (long && !anew) try { return fs.readFileSync(nameOf(p), "utf-8"); } catch { /* not heard yet */ } return undefined; });
  let done = parts.reduce((n, p, i) => n + (texts[i] === undefined ? 0 : p.length), 0);
  if (done) onStatus(`${Math.round((100 * done) / total)}% was heard before, going on from there`);
  return withEngine(m, onStatus, total / RATE > 60, async (e) => {
    const began = Date.now(), before = done, todo = parts.map((_, i) => i).filter((i) => texts[i] === undefined), all = new AbortController();
    const tell = (i: number) => {
      const left = done > before ? ((Date.now() - began) / (done - before)) * (total - done) / 60_000 : 0;
      onStatus(parts.length > 1 ? `listening: part ${texts.filter((t) => t !== undefined).length + 1} of ${parts.length}${left > 1 ? `, about ${Math.round(left)} min left` : ""}${done > before ? ` · ${Math.max(1, Math.round((done - before) / RATE / ((Date.now() - began) / 1000)))}× · ${speed.want} at once` : ""}…` : `listening to ${Math.round(parts[i].length / RATE)} s of speech…`);
    };
    // Several pieces at once only when that is really quicker on this card: it is measured on the first ones.
    const speed = pace(e.slots);
    let now = 0, error: unknown = null;
    const watch = e.slots > 1 && setInterval(async () => {
      if (speed.settled) return;
      const load = await cardLoad(e.card!);
      if (load !== null) speed.load(load);
    }, 3000);
    let finish = () => {};
    const over = new Promise<void>((ok) => (finish = ok));
    const fill = () => {
      while (!error && now < speed.want && todo.length) {
        const i = todo.shift()!;
        now++;
        tell(i);
        (live ? listenLive(e, parts[i]) : listen(e, parts[i], all.signal)).then((text) => {
          texts[i] = text;
          if (long) try { fs.mkdirSync(heard, { recursive: true }); fs.writeFileSync(nameOf(parts[i]), text); } catch { /* it is only heard again */ }
          done += parts[i].length;
          speed.done(parts[i].length / RATE, Date.now() / 1000);
        }).catch((err) => {
          // The first failure stops the others: they are heard again on the processor.
          if (!error) (error = err), all.abort();
        }).finally(() => (now--, fill()));
      }
      if (!now && (error || !todo.length)) finish();
    };
    fill();
    await over;
    if (watch) clearInterval(watch);
    if (error) throw error;
    return parts.flatMap((p, i) => {
      const from = (p.byteOffset - audio.byteOffset) / 4 / RATE;
      return texts[i] ? [{ from, to: from + p.length / RATE, text: texts[i]! }] : [];
    });
  });
}

/** An Arabic text in sound (48 kHz, mono, 16 bits), with the voice of a clip (WAV or MP3). Passage by passage. */
export async function sayArabic(text: string, clip: string, onStatus: (s: string) => void, said: (seconds: number, share: number) => void, more: { /** Each passage as soon as it is said. */ piece?: (rate: number, pcm: Buffer) => void; /** Stopped by the user: what is said so far is given. */ signal?: AbortSignal } = {}): Promise<{ rate: number; pcm: Buffer }> {
  const rate = 48000, ref = fs.readFileSync(clip).toString("base64"), parts = passages(text);
  if (!parts.length) throw new Error("there is nothing to say");
  const out: Buffer[] = [];
  let bytes = 0, i = 0;
  return withEngine(SPEAKER, onStatus, true, async (e) => {
    for (; i < parts.length && !more.signal?.aborted; i++) {
      const p = parts[i];
      // About 13 letters in a second. A passage that comes out much too long repeats itself, or much too short lost words: once more, with another seed.
      const normal = p.text.length / 13 + 0.6;
      let best: Buffer | null = null, far = Infinity;
      for (const seed of [7, 21, 42]) {
        const late = AbortSignal.timeout(Math.round(120_000 + normal * 60_000));
        const r = await patientPost(`${e.url}/tts`, JSON.stringify({ input: p.text, speaker_ref_b64: ref, seed, response_format: "pcm16" }), more.signal ? AbortSignal.any([late, more.signal]) : late, { Authorization: `Bearer ${e.key}` }).catch((err) => { if (more.signal?.aborted) return null; throw err; });
        // Not an error of the card.
        if (!r) break;
        if (!r.ok) throw new Error(`the Arabic voice could not speak: ${(await r.text()).slice(0, 200)}`);
        if (!/rate=48000/.test(r.headers.get("content-type") ?? "")) throw new Error(`the Arabic voice answered ${r.headers.get("content-type")}`);
        const body = await r.arrayBuffer().catch((err) => { if (more.signal?.aborted) return null; throw err; });
        if (!body) break;
        const pcm = Buffer.from(body), ratio = pcm.length / 2 / rate / normal, off = Math.abs(Math.log(Math.max(ratio, 0.01)));
        if (off < far) (far = off), (best = pcm);
        if (ratio > 0.45 && ratio < 2) break;
      }
      if (more.signal?.aborted) break;
      if (e.card && far > Math.log(2.5)) throw new Error("the voice comes out wrong");
      out.push(best!, Buffer.alloc(Math.round(rate * (p.end ? 0.5 : 0.2)) * 2));
      bytes += out.at(-2)!.length + out.at(-1)!.length;
      more.piece?.(rate, Buffer.concat(out.slice(-2)));
      said(bytes / 2 / rate, (i + 1) / parts.length);
    }
    return { rate, pcm: Buffer.concat(out) };
  });
}
/** Whole sentences, of at most about 220 letters; end: a paragraph ends there. */
export function passages(text: string): Array<{ text: string; end: boolean }> {
  const out: Array<{ text: string; end: boolean }> = [];
  for (const line of text.split(/\n+/).map((l) => l.trim()).filter((l) => /[\p{L}\p{N}]/u.test(l))) {
    const bits = line.split(/(?<=[.!?؟؛…])\s+/).flatMap((s) => (s.length <= 220 ? [s] : s.split(/(?<=[،,:])\s+/))).flatMap((s) => (s.length <= 260 ? [s] : s.match(/\S(?:.{0,218}\S)?(?=\s|$)/g) ?? [s]));
    let now = "";
    for (const b of bits) {
      if (now && now.length + b.length > 220) out.push({ text: now, end: false }), (now = "");
      now = now ? `${now} ${b}` : b;
    }
    if (now) out.push({ text: now, end: true });
  }
  // A short line alone (a title, a greeting) makes the voice add words of its own: it is read with its neighbour.
  for (let i = 0; i < out.length && out.length > 1; ) {
    if (out[i].text.length >= 80) { i++; continue; }
    const first = i < out.length - 1 ? i : i - 1, [a, b] = [out[first], out[first + 1]];
    out.splice(first, 2, { text: `${a.text}${/[.!?؟؛،,:…]$/.test(a.text) ? "" : "."} ${b.text}`, end: b.end });
    i = first;
  }
  return out;
}

/** The reader of scans: can it run here, is it here, and its files. */
export const scannerHere = () => ({ possible: Boolean(llamaServer()) && os.totalmem() > 7e9, here: SCANNER.files.every((f) => fs.statSync(path.join(SCANNER.dir, f.name), { throwIfNoEntry: false })?.size === f.size), dir: SCANNER.dir });
export const fetchScanner = (onStatus: (s: string) => void) => ensureModel(SCANNER, onStatus);
export async function dropScanner() {
  if (loaded === SCANNER) {
    if (busy) throw new Error("a scan is being read: try again when it is finished");
    await stop();
  }
  fs.rmSync(SCANNER.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
export interface Crop { file: string; table: boolean; later?: boolean }
/**
 * Pieces of scanned pages, one after the other. pick: those to read, when it is known if a graphics card does the work.
 * each: what is written on one of them, and whether it was read to its end.
 */
export async function readCrops(pick: (onCard: boolean) => Crop[], onStatus: (s: string) => void, each: (c: Crop, text: string, whole: boolean, done: number, of: number, ask: (c: Crop) => Promise<{ text: string; whole: boolean } | null>, atOnce: number) => void | Promise<void>, signal?: AbortSignal): Promise<void> {
  const read = new Set<string>();
  await withEngine(SCANNER, onStatus, true, async (e) => {
    const list = pick(Boolean(e.card));
    const ask = async (c: Crop) => {
      const late = AbortSignal.timeout(10 * 60_000);
      const r = await patientPost(`${e.url}/v1/chat/completions`, JSON.stringify({ stream: true, temperature: 0, max_tokens: c.table ? 6000 : 1500, messages: [{ role: "user", content: [
          { type: "image_url", image_url: { url: `data:image/png;base64,${fs.readFileSync(c.file).toString("base64")}` } },
          { type: "text", text: c.table ? "Table Recognition:" : "OCR:" },
        ] }] }), signal ? AbortSignal.any([late, signal]) : late, { Authorization: `Bearer ${e.key}` }).catch((err) => { if (signal?.aborted) return null; throw err; });
      if (!r) return null;
      if (!r.ok) throw new Error(`the reader of scans answered ${r.status}: ${(await r.text()).slice(0, 200)}`);
      let text = "", whole = true, rest = "", seen = 0;
      const decode = new TextDecoder();
      try {
        for await (const part of r.body as any) {
          const lines = (rest += decode.decode(part, { stream: true })).split("\n");
          rest = lines.pop()!;
          for (const l of lines) {
            if (!l.startsWith("data: {")) continue;
            const got = JSON.parse(l.slice(6));
            if (got.error) throw new Error(`the reader of scans: ${String(got.error.message ?? got.error).slice(0, 200)}`);
            text += got.choices?.[0]?.delta?.content ?? "";
            if (got.choices?.[0]?.finish_reason === "length") whole = false;
          }
          // The same words again and again: it will not stop by itself, and nothing of it is true.
          if (text.length - seen > 300) {
            seen = text.length;
            if (/([^\n]{20,220}?)\1{9,}$/su.test(text.slice(-2400).replace(/<(ecel|lcel|ucel|xcel|nl)>/g, "").replace(/[^>]*$/, ""))) return { text, whole: false };
          }
        }
      } catch (e) {
        if (signal?.aborted) return null;
        throw e;
      }
      return { text, whole };
    };
    // The texts between two tables are read a few at the same time on a card.
    const ahead = new Map<string, Promise<{ got: Awaited<ReturnType<typeof ask>> } | { err: unknown }>>();
    for (const [i, c] of list.entries()) {
      if (signal?.aborted) return;
      if (read.has(c.file)) continue;
      for (let k = i; e.slots > 1 && k < Math.min(list.length, i + e.slots) && !list[k].later; k++) if (!read.has(list[k].file) && !ahead.has(list[k].file)) ahead.set(list[k].file, ask(list[k]).then((got) => ({ got }), (err) => ({ err })));
      const first = await ahead.get(c.file);
      if (first && "err" in first) throw first.err;
      // A table is asked for by scan.ts, in one or more pieces.
      const got = c.later ? { text: "", whole: true } : first ? first.got : await ask(c);
      if (!got) return;
      read.add(c.file);
      await each(c, got.text, got.whole, read.size, list.length, ask, e.slots);
    }
  });
}

/** The memory it takes on the card: its files, and what it works with (MiB). */
const needs = (m: Model) => Math.round((m.files.reduce((n, f) => n + f.size, 0) * 1.05) / 1048576 + 900);
/** The chat models that Ollama holds on the card of this computer, and the memory they take there (MiB). */
export async function chatOnCard(): Promise<Array<{ name: string; mib: number }>> {
  if (!/^https?:\/\/(127\.|localhost|\[::1\])/i.test(OLLAMA_HOST)) return [];
  const own = heldByLlama();
  const r: any = await fetch(`${OLLAMA_HOST}/api/ps`, { signal: AbortSignal.timeout(3000) }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  return [...(own ? [own] : []), ...(r?.models ?? []).filter((m: any) => m?.size_vram > 0).map((m: any) => ({ name: String(m.name ?? m.model), mib: m.size_vram / 1048576 }))];
}
/** Ollama finishes an answer that is being written before it lets the model go. */
export const dropChat = (chat: Array<{ name: string }>) => Promise.all([...(chat.some((c) => c.name === heldByLlama()?.name) ? [stopLlama()] : []), ...chat.map((c) => fetch(`${OLLAMA_HOST}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: c.name, keep_alive: 0 }), signal: AbortSignal.timeout(10_000) }).then((r) => r.text()).catch(() => ""))]);
/** The card with room for this model: the chat model waits outside meanwhile (Ollama takes it back by itself at the next answer). */
async function roomyCard(bin: string, m: Model, onStatus: (s: string) => void): Promise<Card | null> {
  let card = await findCard(bin);
  if (!card || !(isReal(card) || verdict(card)) || failed.has(card.name) || verdict(card)?.good === false || card.total < needs(m)) return card;
  const chat = await chatOnCard(), held = chat.reduce((n, c) => n + c.mib, 0);
  // Some drivers do not say what the other programs hold.
  if (!chat.length || Math.min(card.free, card.total - held) >= needs(m)) return card;
  onStatus("making room on the graphics card…");
  await dropChat(chat);
  for (const end = Date.now() + 15_000; Date.now() < end; await new Promise((ok) => setTimeout(ok, 500))) {
    const left = (await chatOnCard()).reduce((n, c) => n + c.mib, 0);
    card = (await findCard(bin)) ?? card;
    if (Math.min(card.free, card.total - left) >= needs(m)) return card;
  }
  // Still held: what is really free decides.
  const left = (await chatOnCard()).reduce((n, c) => n + c.mib, 0);
  return { ...card, free: Math.min(card.free, Math.max(0, card.total - left)) };
}
/** The card for this work, or why it is the processor. */
async function cardFor(bin: string, m: Model, onStatus: (s: string) => void): Promise<{ card: Card | null; why: string }> {
  if (!wantsCard()) return { card: null, why: "" };
  const card = await roomyCard(bin, m, onStatus);
  if (!card) return { card: null, why: "" };
  const v = verdict(card);
  if (failed.has(card.name) || v?.good === false) return { card: null, why: `${card.name}: ${v?.why || "it failed"}` };
  if (card.free < needs(m)) return { card: null, why: `${card.name} has ${(card.free / 1024).toFixed(1)} GB free, ${(needs(m) / 1024).toFixed(1)} are needed${card.total > needs(m) ? " (the chat model may be holding them)" : ""}` };
  if (v) return { card, why: "" };
  // Only the quick model has clips to be tried with. For the others, a card not tried yet must be a real one.
  if (m !== FIHRIA) return { card: isReal(card) ? card : null, why: isReal(card) ? "" : `${card.name}: not tried yet` };
  onStatus(`trying the graphics card (${card.name}), one time…`);
  let bad: string;
  const e = await launch(bin, m, card, 1).catch((err) => String(err?.message ?? err).slice(0, 200));
  // It did not take the model (its memory, its driver): tried again the next time Nabih is opened.
  if (typeof e === "string") return failed.add(card.name), { card: null, why: `${card.name}: ${e}` };
  try {
    const on = e;
    bad = await Promise.race([tryCard((clip) => hear(on, clip, "mp3", 11)), new Promise<string>((ok) => setTimeout(ok, 60_000, "it is too slow").unref())]);
  } catch (err: any) {
    bad = String(err?.message ?? err).slice(0, 200);
  }
  await end(e.proc);
  judge(card, !bad, bad);
  return bad ? { card: null, why: `${card.name}: ${bad}` } : { card, why: "" };
}

/** The engine with this model: started when it is not, kept for the next minutes. Long work goes to the graphics card when it can. */
async function withEngine<T>(m: Model, onStatus: (s: string) => void, long: boolean, work: (e: Engine) => Promise<T>): Promise<T> {
  const bin = llamaServer();
  if (!bin) throw new Error("the engine of the speech models is not here (it comes with the Nabih app)");
  await ensureModel(m, onStatus);
  // One model at a time: a sound that is being heard is finished before the voice speaks.
  while (busy && loaded !== m) await new Promise((ok) => setTimeout(ok, 300));
  clearTimeout(idle);
  busy++;
  try {
    // Another work with the same model: the engine is shared.
    if (busy === 1 || !engine) {
      const before = engine, same = loaded === m;
      loaded = m;
      engine = (async () => {
        await ending;
        let old = (await before?.catch(() => null)) ?? null;
        if (old && (!same || old.proc.exitCode !== null)) await end(old.proc), (old = null);
        if (old && !long) return old;
        const { card, why } = long ? await cardFor(bin, m, onStatus) : { card: null, why: "" };
        if (long) onStatus(setLast(card ? `on the graphics card (${card.name})` : `on the processor${why ? `: ${why}` : ""}`));
        if (old && !card) return old;
        if (old) await end(old.proc);
        if (!card) return launch(bin, m, null);
        // Too much for its memory with several places: with one.
        return launch(bin, m, card).catch((err) => { if (slotsOn(m, card) < 2) throw err; return launch(bin, m, card, 1); }).catch((err) => {
          failed.add(card.name);
          onStatus(setLast(`on the processor: ${card.name} did not take the model (${String(err?.message ?? err).slice(0, 120)})`));
          return launch(bin, m, null);
        });
      })();
    }
    let mine = engine!;
    let e = await mine.catch((err) => {
      if (engine === mine) engine = null;
      throw err;
    });
    try {
      return await work(e);
    } catch (err: any) {
      if (!e.card) throw err;
      // It may be only too much at the same time: the same card, one piece after the other.
      if (e.slots > 1) {
        const card = e.card;
        await end(e.proc);
        const one = await launch(bin, m, card, 1).catch(() => null);
        if (one) {
          engine = mine = Promise.resolve(one);
          e = one;
          const got = await work(one).then((x) => ({ x }), (again) => ((err = again), null));
          if (got) return got.x;
        }
      }
      // The card gave up (its memory was taken, its driver stopped): the processor goes on from there.
      failed.add(e.card!.name);
      onStatus(setLast(`on the processor: ${e.card!.name} stopped (${String(err?.message ?? err).slice(0, 120)})`));
      await end(e.proc);
      if (engine === mine || !engine) engine = launch(bin, m, null);
      return await work(await engine!);
    }
  } finally {
    if (--busy === 0) {
      // On a card, its memory goes back at once: the chat model needs it now.
      const e = await engine?.catch(() => null);
      if (busy === 0) {
        if (e?.card) await stop();
        else clearTimeout(idle), (idle = setTimeout(() => void stop(), IDLE_MS)), idle.unref();
      }
    }
  }
}
