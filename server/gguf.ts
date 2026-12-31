/**
 * Models in GGUF files: a file of this computer (LM Studio, Downloads, a USB key...) or a page of Hugging Face, added to Ollama.
 * After that the model is in the list like the others. One at a time, in the background.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { ensureOllamaRunning, findOllama } from "../scripts/setup-core.mjs";
import { NUM_CTX, OLLAMA_HOST, WORK } from "./config.ts";
import { uses } from "./llama.ts";
import { listModels } from "./models.ts";

export interface GgufState {
  status: "idle" | "working" | "ready" | "error";
  /** The name in Ollama, once it is known. */
  model: string;
  label: string;
  step: string;
  done: number;
  total: number;
  error: string;
  /** Added, but something has to be known about it. */
  note: string;
  /** false = it is in the list but did not start here. */
  works: boolean;
}
const idle = (): GgufState => ({ status: "idle", model: "", label: "", step: "", done: 0, total: 0, error: "", note: "", works: true });
let state = idle();
let stop: AbortController | null = null;
export const ggufState = () => ({ ...state });

const SHARD = /-(\d{5})-of-(\d{5})(?=\.gguf$)/i;
const isGguf = (f: string) => /\.gguf$/i.test(f);
const isPictures = (f: string) => /mmproj/i.test(path.basename(f));
const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;

/** A call to Ollama that can last: Node's fetch gives up after five minutes without a word. */
function call(route: string, o: { method?: string; body?: unknown; file?: string; onLine?: (j: any) => void; onSent?: (n: number) => void; signal?: AbortSignal } = {}): Promise<{ status: number; last: any }> {
  return new Promise((done, fail) => {
    const url = `${OLLAMA_HOST}${route}`;
    const text = o.body === undefined ? undefined : JSON.stringify(o.body);
    const length = o.file ? fs.statSync(o.file).size : text ? Buffer.byteLength(text) : 0;
    const req = (url.startsWith("https:") ? https : http).request(url, { method: o.method ?? "POST", signal: o.signal, headers: { "Content-Type": o.file ? "application/octet-stream" : "application/json", "Content-Length": length } }, (r) => {
      let rest = "";
      let last: any = null;
      let error = "";
      const line = (l: string) => {
        if (!l.trim()) return;
        try {
          last = JSON.parse(l);
        } catch {
          if ((r.statusCode ?? 500) >= 400) error ||= l.trim().slice(0, 300);
          return;
        }
        if (last?.error) error ||= typeof last.error === "string" ? last.error : String(last.error.message ?? JSON.stringify(last.error));
        else o.onLine?.(last);
      };
      r.setEncoding("utf-8");
      r.on("data", (d: string) => {
        const parts = (rest + d).split("\n");
        rest = parts.pop() ?? "";
        parts.forEach(line);
      });
      r.on("error", fail);
      r.on("end", () => {
        line(rest);
        if (error) fail(new Error(error));
        else done({ status: r.statusCode ?? 500, last });
      });
    });
    req.on("error", fail);
    if (o.file) {
      const input = fs.createReadStream(o.file, { highWaterMark: 4 * 1024 * 1024 });
      let sent = 0;
      input.on("data", (d) => o.onSent?.((sent += d.length)));
      input.on("error", (e) => req.destroy(e));
      input.pipe(req);
    } else req.end(text);
  });
}

/** The first facts written in the file: what it is, without reading the gigabytes after them. */
export function ggufHead(file: string): Record<string, string | number> {
  const fd = fs.openSync(file, "r");
  try {
    const b = Buffer.alloc(256 * 1024);
    const n = fs.readSync(fd, b, 0, b.length, 0);
    if (n < 24 || b.toString("latin1", 0, 4) !== "GGUF") throw new Error(`${path.basename(file)} is not a GGUF model (or its download is not finished).`);
    const out: Record<string, string | number> = {};
    if (b.readUInt32LE(4) < 2) return out;
    let p = 24;
    const text = () => {
      const len = Number(b.readBigUInt64LE(p));
      p += 8 + len;
      if (p > n) throw new RangeError();
      return b.toString("utf-8", p - len, p);
    };
    const size = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8];
    try {
      for (let i = Number(b.readBigUInt64LE(16)); i > 0; i--) {
        const key = text();
        const type = b.readUInt32LE(p);
        p += 4;
        if (type === 8) out[key] = text();
        else if (type === 9 || size[type] === undefined) break; // the lists of words come after the facts
        else {
          if (type === 4) out[key] = b.readUInt32LE(p);
          p += size[type];
        }
      }
    } catch {
      /* the end of what was read */
    }
    return out;
  } finally {
    fs.closeSync(fd);
  }
}

/** All the parts of a model cut in several files. */
export function partsOf(file: string): string[] {
  const m = SHARD.exec(file);
  if (!m) return [file];
  const all = Array.from({ length: Number(m[2]) }, (_, i) => file.replace(SHARD, `-${String(i + 1).padStart(5, "0")}-of-${m[2]}`));
  const missing = all.filter((f) => !fs.existsSync(f));
  if (missing.length) throw new Error(`This model is in ${all.length} files and ${missing.length === 1 ? "one is" : `${missing.length} are`} missing: ${missing.slice(0, 3).map((f) => path.basename(f)).join(", ")}. Put them all in the same folder.`);
  return all;
}

const words = (f: string) => path.basename(f).toLowerCase().replace(SHARD, "").replace(/\.gguf$/, "").replace(/mmproj|model/g, "").replace(/[-_.]?(ud-)?(i?q\d\w*|b?f(16|32)|fp16)$/i, "").replace(/[^a-z0-9]+/g, "");
/** The part that lets the model see pictures (mmproj), when it is beside the model and is its own. */
export function picturesOf(file: string): string | null {
  const dir = path.dirname(file);
  const near = fs.readdirSync(dir).filter(isGguf);
  const eyes = near.filter(isPictures);
  const models = new Set(near.filter((f) => !isPictures(f)).map(words));
  const mine = eyes.filter((f) => words(f) && (words(f).includes(words(file)) || words(file).includes(words(f))));
  // A folder with this model only: its mmproj often has no name ("mmproj-F16.gguf").
  const list = mine.length ? mine : models.size === 1 ? eyes.filter((f) => !words(f)) : [];
  list.sort((a, b) => Number(/f16/i.test(b)) - Number(/f16/i.test(a)) || a.localeCompare(b));
  return list.length ? path.join(dir, list[0]) : null;
}

export const nameFor = (file: string) =>
  `${path.basename(file).replace(SHARD, "").replace(/\.gguf$/i, "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9._-]+/g, "-").replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "").slice(0, 70) || "model"}:gguf`;

export type Source = { file: string } | { pull: string };
/** What was typed, pasted or chosen: a file, a folder, a page of Hugging Face, or a name of Ollama. */
export function sourceOf(typed: string): Source {
  let t = typed.trim().replace(/^["'«“]+|["'»”]+$/g, "").replace(/^ollama\s+(run|pull)\s+/i, "").trim();
  if (!t) throw new Error("Give the .gguf file, or the address of its page on Hugging Face.");
  const hf = /^(?:https?:\/\/)?(?:www\.)?(?:huggingface\.co|hf\.co)\/([\w.-]+)\/([\w.-]+?)(?::([\w.-]+))?(?:\/(?:tree|blob|resolve|raw)\/[^/?#]+(?:\/([^?#]*))?)?\/?(?:[?#].*)?$/i.exec(t);
  if (hf) {
    const file = path.posix.basename(decodeURIComponent(hf[4] ?? ""));
    if (isPictures(file)) throw new Error("This is only the part that sees pictures (mmproj). Give the page of the model itself: its picture part comes with it.");
    const quant = /(?:UD-)?(?:I?Q\d[\w]*|BF16|F16|F32)(?=[-.]|$)/i.exec(file)?.[0];
    const tag = hf[3] || (isGguf(file) ? (SHARD.test(file) ? quant : file) : quant) || "";
    return { pull: `huggingface.co/${hf[1]}/${hf[2]}${tag ? `:${tag}` : ""}` };
  }
  if (/^https?:\/\//i.test(t)) throw new Error("Only the pages of huggingface.co can be added directly. From another site: download the .gguf file, then choose it here.");
  if (/^[\w.-]+\/[\w.-]*gguf[\w.-]*(:[\w.-]+)?$/i.test(t) && !fs.existsSync(path.resolve(WORK, t))) return { pull: `huggingface.co/${t}` };
  if (/^file:\/\//i.test(t)) t = decodeURIComponent(new URL(t).pathname).replace(/^\/(?=[a-z]:)/i, "");
  const file = path.resolve(WORK, t.replace(/^~(?=[\\/]|$)/, os.homedir()));
  const st = fs.statSync(file, { throwIfNoEntry: false });
  if (st?.isDirectory()) {
    const list = fs.readdirSync(file).filter((f) => isGguf(f) && !isPictures(f) && (SHARD.exec(f)?.[1] ?? "00001") === "00001");
    if (list.length === 1) return { file: path.join(file, list[0]) };
    throw new Error(list.length ? `There are ${list.length} models in this folder. Choose one: ${list.slice(0, 6).join(", ")}` : "There is no .gguf file in this folder.");
  }
  if (st) return { file };
  if (isGguf(t) || /[\\]|^[/~.]|^[a-z]:/i.test(t)) throw new Error(`The file was not found: ${file}`);
  if (/^[\w.-]+(\/[\w.-]+)?(:[\w.-]+)?$/.test(t)) return { pull: t };
  throw new Error("This is not a .gguf file, nor an address of Hugging Face.");
}

const local = () => /^https?:\/\/(127\.|localhost|\[::1\])/i.test(OLLAMA_HOST);
const show = async (model: string) => (await call("/api/show", { body: { model } }).catch(() => null))?.last ?? null;

/** Ollama keeps its own copy: it must have the room for it. */
async function roomFor(bytes: number, signal: AbortSignal) {
  if (!local()) return;
  let dir = process.env.OLLAMA_MODELS || path.join(os.homedir(), ".ollama", "models");
  // Where the models really are, said by one of them: the folder can be moved in the settings of Ollama.
  const tags = await call("/api/tags", { method: "GET", signal });
  const one = tags.last?.models?.[0]?.name;
  const from = one ? /^FROM\s+(.+?)[\\/]blobs[\\/]sha256-/m.exec((await show(one))?.modelfile ?? "")?.[1] : undefined;
  if (from) dir = from.replace(/^"/, "");
  while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
  let free = Infinity;
  try {
    const s = fs.statfsSync(dir);
    free = s.bavail * s.bsize;
  } catch {
    /* not known: Ollama says it */
  }
  if (free < bytes + 1e9) throw new Error(`Not enough room on the disk: Ollama makes its own copy of the model, ${gb(bytes)}, and ${gb(free)} are free in ${dir}.`);
}

async function addFile(file: string, signal: AbortSignal): Promise<string> {
  if (!isGguf(file)) throw new Error(`${path.basename(file)} is not a .gguf file.`);
  const head = ggufHead(partsOf(file)[0]);
  const kind = String(head["general.type"] ?? "");
  const arch = String(head["general.architecture"] ?? "");
  if (kind === "adapter") throw new Error("This file is only an adapter (LoRA): it needs its full model. Give the complete model in GGUF.");
  if (kind === "mmproj" || arch === "clip") throw new Error("This is only the part that sees pictures (mmproj). Choose the file of the model: this one is added with it when it is in the same folder.");
  if (/bert|embed|whisper|^t5encoder$/i.test(arch)) throw new Error(`This model (${arch}) does not chat: Nabih cannot talk with it.`);
  const eyes = picturesOf(file);
  const all = [...partsOf(file), ...(eyes ? [eyes] : [])];
  const sizes = all.map((f) => fs.statSync(f).size);
  const total = sizes.reduce((a, b) => a + b, 0);
  await roomFor(total, signal);
  state.total = total * 2; // read once for its fingerprint, once to copy it
  const files: Record<string, string> = {};
  let before = 0;
  for (const [i, f] of all.entries()) {
    state.step = "Checking the file";
    const hash = crypto.createHash("sha256");
    const input = fs.createReadStream(f, { highWaterMark: 4 * 1024 * 1024, signal });
    let read = 0;
    input.on("data", (d) => (state.done = before + (read += d.length)));
    await pipeline(input, hash);
    const digest = `sha256:${hash.digest("hex")}`;
    files[path.basename(f)] = digest;
    before += sizes[i];
    if ((await call(`/api/blobs/${digest}`, { method: "HEAD", signal })).status !== 200) {
      state.step = "Copying the model into Ollama";
      const r = await call(`/api/blobs/${digest}`, { file: f, signal, onSent: (n) => (state.done = before + n) });
      if (r.status >= 300) throw new Error(`Ollama refused the file (HTTP ${r.status}).`);
    }
    before += sizes[i];
    state.done = before;
  }
  // The same file added before keeps its name; another file with this name gets a number.
  let name = nameFor(file);
  const marks = Object.values(files).map((d) => d.slice(7));
  for (let n = 2; ; n++) {
    const was = await show(name);
    if (!was || marks.some((d) => String(was.modelfile ?? "").includes(d))) break;
    name = nameFor(file).replace(/:gguf$/, `-${n}:gguf`);
  }
  state.step = "Adding the model";
  await call("/api/create", { body: { model: name, files, stream: true }, signal });
  return name;
}

async function pull(name: string, signal: AbortSignal): Promise<string> {
  state.step = "Downloading the model";
  const sizes = new Map<string, [number, number]>();
  await call("/api/pull", {
    body: { model: name, stream: true },
    signal,
    onLine: (j) => {
      if (j.digest && j.total) sizes.set(j.digest, [j.completed ?? 0, j.total]);
      state.done = [...sizes.values()].reduce((a, x) => a + x[0], 0);
      state.total = [...sizes.values()].reduce((a, x) => a + x[1], 0);
    },
  });
  return name;
}

function plain(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  if (/ECONNREFUSED|ECONNRESET|socket hang up/i.test(m)) return "Ollama does not answer. Open Ollama and try again.";
  if (/manifest.*(40[134])|invalid username|repository not found|file does not exist|not found/i.test(m) && !/^The file was not found/.test(m)) return "This model was not found. Check the address: the page must be public and have .gguf files.";
  if (/no such host|lookup |timeout|network|dial tcp/i.test(m)) return "The download stopped: no internet connection? Add it again, it goes on where it stopped.";
  if (/no space|not enough space|disk full/i.test(m)) return "The disk is full: make some room, then add it again.";
  if (/exceeds file size|unexpected EOF|tensor .*out of bounds|invalid file magic/i.test(m)) return "This file is not complete: its download was cut. Download it again.";
  if (/unknown (model )?architecture|unsupported (model )?architecture/i.test(m)) return "This Ollama does not know this kind of model yet. Update Ollama, then choose the model again.";
  if (/requires more system memory|out of memory|insufficient memory|cannot allocate|unable to allocate/i.test(m)) return "This computer does not have enough memory for it. Take a smaller one (for example Q4 instead of Q8).";
  return m.slice(0, 400);
}

/** One short answer, to know now that the model starts. */
async function tryIt(name: string, signal: AbortSignal) {
  state.step = "Starting the model";
  state.done = state.total = 0;
  try {
    uses(name);
    const r = await call("/api/chat", { body: { model: name, messages: [{ role: "user", content: "Say OK." }], stream: false, options: { num_ctx: NUM_CTX, num_predict: 8 } }, signal: AbortSignal.any([signal, AbortSignal.timeout(600_000)]) });
    if (!r.last?.message) throw new Error("it gave no answer");
  } catch (err) {
    if (signal.aborted) return;
    state.works = false;
    state.note = `It is added, but it did not start here: ${plain(err)}`;
  }
}

export function addGguf(typed: string): GgufState {
  if (state.status === "working") return ggufState();
  state = idle();
  let source: Source;
  try {
    source = sourceOf(typed);
  } catch (err) {
    state = { ...idle(), status: "error", error: plain(err) };
    return ggufState();
  }
  const label = "file" in source ? path.basename(source.file) : source.pull.replace(/^huggingface\.co\//, "");
  state = { ...idle(), status: "working", label, step: "Looking at the model" };
  const own = (stop = new AbortController());
  void (async () => {
    try {
      if (!(await ensureOllamaRunning(findOllama()))) throw new Error("Ollama does not answer. Open Ollama and try again.");
      const name = "file" in source ? await addFile(source.file, own.signal) : await pull(source.pull, own.signal);
      state.model = name;
      const info = (await listModels()).find((m) => m.name === name || m.name === `${name}:latest`);
      if (!info) throw new Error("This model does not chat: Nabih cannot talk with it.");
      state.model = info.name;
      if (info.tools === false) state.note = "It does not know how to use tools by itself: Nabih guides it, and simple requests work best.";
      await tryIt(info.name, own.signal);
      if (own.signal.aborted) {
        // Stopped when it was already in the list: it stays there.
        state = idle();
        return;
      }
      state = { ...state, status: "ready", step: "" };
    } catch (err) {
      state = own.signal.aborted ? idle() : { ...state, status: "error", step: "", error: plain(err) };
    }
  })();
  return ggufState();
}
export function stopGguf(): GgufState {
  stop?.abort();
  if (state.status !== "working") state = idle();
  return ggufState();
}

interface Tag { name: string; size?: number; details?: { parent_model?: string } }
/** Ollama has this file already: added here, by its page of Hugging Face, or by the user with "ollama create". */
export function hasIt(file: string, size: number, tags: Tag[]): boolean {
  const base = path.basename(file).toLowerCase();
  const own = nameFor(file).replace(/:gguf$/, "");
  const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "");
  return tags.some((t) => {
    const n = t.name.toLowerCase();
    const has = t.size ?? 0;
    // With its picture part, the model is larger than the file. Smaller: another file with the same name.
    if (has >= size * 0.99 && ((n.endsWith(":gguf") && n.replace(/(-\d+)?:gguf$/, "") === own) || n === `${own}:gguf` || path.basename((t.details?.parent_model ?? "").replace(/\\/g, "/")).toLowerCase() === base)) return true;
    return Math.abs(has - size) < 100_000 && words(file).length > 3 && flat(n).includes(words(file));
  });
}

export interface Found { path: string; name: string; folder: string; size: number; added: boolean }
/** The .gguf files already on this computer, where people and other programs keep them. */
export async function foundGguf(): Promise<Found[]> {
  const home = os.homedir();
  const data = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const places: Array<[string, number]> = [
    [WORK, 2], [path.join(home, "Downloads"), 2], [path.join(home, "Desktop"), 2], [path.join(home, "Documents"), 2], [path.join(home, "models"), 3],
    [path.join(home, ".lmstudio", "models"), 4], [path.join(home, ".cache", "lm-studio", "models"), 4], [path.join(home, ".cache", "llama.cpp"), 2],
    [path.join(data, "llama.cpp"), 2], [path.join(data, "nomic.ai", "GPT4All"), 2], [path.join(home, "jan", "models"), 4],
  ];
  const found = new Map<string, Found>();
  const until = Date.now() + 4000;
  // Without an answer of Ollama, nothing is known as added.
  const tags: Tag[] = (await call("/api/tags", { method: "GET", signal: AbortSignal.timeout(4000) }).catch(() => null))?.last?.models ?? [];
  const walk = async (dir: string, deep: number): Promise<void> => {
    if (Date.now() > until || found.size > 100) return;
    const list = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory() && deep > 0 && !/^(node_modules|\.git|AppData)$/i.test(e.name)) await walk(p, deep - 1);
      else if ((e.isFile() || e.isSymbolicLink()) && isGguf(e.name) && !isPictures(e.name) && (SHARD.exec(e.name)?.[1] ?? "00001") === "00001") {
        let size = 0;
        try {
          for (const f of partsOf(p)) size += (await fs.promises.stat(f)).size;
        } catch {
          continue; // a part is missing, or a dead link
        }
        if (size < 5e6) continue; // not a model
        found.set(p, { path: p, name: e.name.replace(SHARD, ""), folder: dir.startsWith(home) ? `~${dir.slice(home.length)}` : dir, size, added: hasIt(p, size, tags) });
      }
    }
  };
  for (const [dir, deep] of places) await walk(dir, deep);
  return [...found.values()].sort((a, b) => Number(a.added) - Number(b.added) || a.name.localeCompare(b.name)).slice(0, 60);
}
