/**
 * Docling (docling-project, MIT) reads PDF files as they are laid out: titles, paragraphs in their real order, lists,
 * tables with merged cells, pictures, and scanned pages in Arabic or French.
 * It is installed once in Nabih's own folder (its own Python, about 0.8 GB to download); the PDF files stay on the computer.
 * What was read is kept, page by page: a page that was not read by Docling is read by pdfText.ts.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { withoutKeys } from "./keys.ts";
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { dropDir, DATA_DIR, STATE } from "./config.ts";
import { cardBroke, cardFolder, cardState, installCard, readOn, removeCard, setCardLast, type Place } from "./doclingCard.ts";
import { fetchFiles, type Wanted } from "./downloads.ts";
import { readScans, scanBest, scanOn, waits } from "./scan.ts";

/** Changes when what is installed changes. */
const VERSION = "2.159.1-1";
/** Changes when the reading changes: what was kept is read again. */
const READING = "2";
const WIN = process.platform === "win32";
const HOME = process.env.NABIH_DOCLING_DIR || (WIN && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Nabih", "docling") : path.join(STATE, "docling"));
const MODELS = path.join(HOME, "models");
const CACHE = path.join(HOME, "read", READING);
const PY = path.join(HOME, "env", ...(WIN ? ["Scripts", "python.exe"] : ["bin", "python"]));
const READY = path.join(HOME, "ready.json");
const OFF = path.join(HOME, "off");
const NEED = 4e9; // free space during the installation

export const UV: Record<string, Wanted> = {
  "win32-x64": { url: "https://github.com/astral-sh/uv/releases/download/0.11.32/uv-x86_64-pc-windows-msvc.zip", name: "uv.zip", size: 25726255, sha256: "acfde570451cfdb8689fa159a138ee805ba4e241c466432750302c86254b0984" },
  "linux-x64": { url: "https://github.com/astral-sh/uv/releases/download/0.11.32/uv-x86_64-unknown-linux-gnu.tar.gz", name: "uv.tar.gz", size: 26296576, sha256: "aab924fd522efd06f1c5f3b93a243864fc453132c94b2dc49f1371b528a4b967" },
};
const HF = "https://huggingface.co";
const LAYOUT = "docling-project--docling-layout-heron", TABLE = "docling-project--docling-models/model_artifacts/tableformer/accurate";
const LAYOUT_URL = `${HF}/docling-project/docling-layout-heron/resolve/8f39ad3c0b4c58e9c2d2c84a38465abf757272d8`;
const TABLE_URL = `${HF}/docling-project/docling-models/resolve/fc0f2d45e2218ea24bce5045f58a389aed16dc23/model_artifacts/tableformer/accurate`;
const MODEL_FILES: Wanted[] = [
  { url: `${LAYOUT_URL}/config.json`, name: `${LAYOUT}/config.json`, size: 3268, sha256: "fdea30805ce2f5666b147fca941dcdd27ad468e27d6ed21902207d3da056a97d" },
  { url: `${LAYOUT_URL}/preprocessor_config.json`, name: `${LAYOUT}/preprocessor_config.json`, size: 444, sha256: "cd38cd59999e7a95d68e487fbe5132df3d4e5c32a0836add57e6126ba0c4eaf1" },
  { url: `${LAYOUT_URL}/model.safetensors`, name: `${LAYOUT}/model.safetensors`, size: 171658996, sha256: "00333a43451945aaf89db8ca9c0a17e75d1537c17db60fdb91aa95f4c7929e0c" },
  { url: `${TABLE_URL}/tm_config.json`, name: `${TABLE}/tm_config.json`, size: 7060, sha256: "984e122ceb8ccf84d84c9d2882f6f2302a44b4f1e577babd6289892c36f3cffd" },
  { url: `${TABLE_URL}/tableformer_accurate.safetensors`, name: `${TABLE}/tableformer_accurate.safetensors`, size: 212758388, sha256: "2a7d6c924b3cd12fb99a09280ca9c33a89c5d60b93253617d2e088c1a40374d9" },
  { url: `${HF}/PaddlePaddle/arabic_PP-OCRv5_mobile_rec_onnx/resolve/14aaedcd75825982689ecf5cd64ab33ee083215a/inference.onnx`, name: "ocr-arabic/inference.onnx", size: 7998947, sha256: "799113ebf267fbe742deb99eb36e8d42c9ddc5291ceacf92add41b4d52a59110" },
];

/** The model that says what a picture is (chart, map, logo, photo…). It came later: it is added to what is already installed. */
const KINDS = "docling-project--DocumentFigureClassifier-v2.5";
const KINDS_URL = `${HF}/docling-project/DocumentFigureClassifier-v2.5/resolve/f859dfbff5c9916cd996942d4b0db7fa25808220`;
const KIND_FILES: Wanted[] = [
  { url: `${KINDS_URL}/config.json`, name: `${KINDS}/config.json`, size: 2522, sha256: "dbed0349fb8b12fad95d8ff7f43b062c40971e06d9d957b25e90d91dfd3bd77e" },
  { url: `${KINDS_URL}/preprocessor_config.json`, name: `${KINDS}/preprocessor_config.json`, size: 377, sha256: "118dc069572036346fbacc3e15586089d3f8a9aaf9036c0c54b4666236a28032" },
  { url: `${KINDS_URL}/model.safetensors`, name: `${KINDS}/model.safetensors`, size: 16378200, sha256: "6bf1e44d6bce316dcade6eb9929d8f8d23b6e8d9d29062b3b4011cff87c7c3cd" },
];

/** The data of a chart. exact: its figures are written on it; otherwise they were measured or read by a model. */
export interface PdfChart { type: "bar" | "line" | "pie"; title: string; labels: string[]; series: Array<{ name: string; values: number[]; color?: string }>; exact: boolean; horizontal?: boolean; stacked?: boolean; percent?: boolean; by?: string; /** Measured, and a model that sees read the same. */ checked?: boolean; /** What else is written on it: unit, source. */ rest?: string[] }

export interface PdfBlock {
  type: "title" | "heading" | "text" | "list" | "caption" | "header" | "footer" | "table" | "picture";
  box: [number, number, number, number] | null;
  text?: string; mark?: string; size?: number; bold?: boolean; serif?: boolean; color?: string;
  rows?: string[][]; joined?: Array<[number, number, number, number]>; heads?: number[]; cols?: number[] | null;
  file?: string; width?: number; height?: number;
  /** A picture: what it is and how sure; its words (drawn: they are text in the file, not read by OCR); the data measured on it. */
  kind?: string; sure?: number; drawn?: boolean; words?: string[]; chart?: PdfChart;
  /** What a model that sees pictures says of it, without the figures that are not written on it. */
  says?: string;
  /** On a scan: the picture of this piece, until PaddleOCR-VL has read it (scan.ts); read: its words are the ones kept. */
  crop?: string; read?: boolean;
  /** Figures of a table that the two readers read differently: row, column, what the other one read. */
  doubt?: Array<[number, number, string]>;
  /** Where the cells are on that picture: row, column, left, top, right, bottom. */
  cells?: Array<[number, number, number, number, number, number]>;
  /** The frames follow the ruled lines and agree with the rows that were found: each cell can be read alone. */
  grid?: boolean;
}
export interface PdfPage { page: number; size: [number, number]; scan: boolean; blocks: PdfBlock[]; /** The model that read this scan after Docling. */ by?: string; /** 2: straightened, and read as sharp as can be. */ v?: number; /** Only its tables were read by that model. */ part?: boolean }
type Status = (s: string) => void;

// ------------------------------------------------------------------ installation
let step = "", failed = "", installing: Promise<void> | null = null;
const listeners = new Set<Status>();
const tell = (s: string) => {
  step = s;
  for (const f of listeners) f(s);
};
export const isReady = () => {
  try {
    return JSON.parse(fs.readFileSync(READY, "utf-8")).version === VERSION && fs.existsSync(PY);
  } catch {
    return false;
  }
};
const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM";
  }
};

export function doclingState() {
  const supported = Boolean(UV[`${process.platform}-${process.arch}`]);
  return { status: !supported ? "unsupported" : fs.existsSync(OFF) ? "off" : isReady() ? "ready" : installing ? "installing" : "no", step, error: failed, folder: HOME };
}

/** The environment of the Python of Nabih: nothing of another Python of the computer, nothing from the internet while reading. */
function env(more: Record<string, string> = {}) {
  const e: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(withoutKeys())) if (!/^(PYTHON|VIRTUAL_ENV|CONDA|UV_|PIP_|HF_|TRANSFORMERS_)/i.test(k)) e[k] = v;
  return { ...e, PYTHONUTF8: "1", PYTHONDONTWRITEBYTECODE: "1", ...more };
}

/** Runs a program without a window; its last lines are given when it fails. */
function runHidden(exe: string, args: string[], more: Record<string, string> = {}) {
  return new Promise<void>((ok, no) => {
    const p = spawn(exe, args, { env: env(more), cwd: HOME, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let last = "";
    const keep = (d: Buffer) => (last = (last + d).slice(-1500));
    p.stdout.on("data", keep);
    p.stderr.on("data", keep);
    p.on("error", no);
    p.on("exit", (code) => (code === 0 ? ok() : no(new Error(last.trim().split("\n").slice(-4).join(" ").slice(0, 500) || `stopped (${code})`))));
  });
}
const size = (dir: string): number => {
  let n = 0;
  try {
    for (const e of fs.readdirSync(dir, { withFileTypes: true, recursive: true })) if (e.isFile()) n += fs.statSync(path.join(e.parentPath, e.name), { throwIfNoEntry: false })?.size ?? 0;
  } catch { /* being written */ }
  return n;
};

async function doInstall() {
  fs.mkdirSync(HOME, { recursive: true });
  // One installation at a time, also when Nabih is open in the desktop app and in a terminal.
  const lock = path.join(HOME, "installing");
  const other = Number(fs.existsSync(lock) && fs.readFileSync(lock, "utf-8"));
  if (other && other !== process.pid && alive(other)) {
    tell("being installed by another Nabih window…");
    while (alive(other) && fs.existsSync(lock)) await new Promise((r) => setTimeout(r, 1500));
    if (isReady()) return;
  }
  fs.writeFileSync(lock, String(process.pid));
  try {
    const free = fs.statfsSync(HOME);
    if (free.bavail * free.bsize < NEED) throw new Error(`Docling needs ${NEED / 1e9} GB of free disk space during its installation`);
    const pack = UV[`${process.platform}-${process.arch}`];
    const tools = path.join(HOME, "tools");
    const uv = path.join(tools, WIN ? "uv.exe" : "uv");
    if (!fs.existsSync(uv)) {
      tell("step 1 of 3: preparing…");
      await fetchFiles([pack], tools, "Docling", (p) => tell(`step 1 of 3: preparing… ${p}%`));
      const tar = WIN ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
      // From its folder (cwd = HOME), with short names: the tar of Windows cannot open a path with Arabic letters.
      await runHidden(tar, ["-xf", path.join("tools", pack.name), "-C", "tools", ...(WIN ? [] : ["--strip-components=1"])]);
      fs.rmSync(path.join(tools, pack.name), { force: true });
    }
    const store = path.join(HOME, "download");
    const uvEnv = { UV_PYTHON_INSTALL_DIR: path.join(HOME, "python"), UV_CACHE_DIR: store, UV_NO_CONFIG: "1", UV_PYTHON_PREFERENCE: "only-managed", UV_NO_PROGRESS: "1", UV_HTTP_TIMEOUT: "120", UV_PYTHON_INSTALL_REGISTRY: "0", UV_PYTHON_INSTALL_BIN: "0" };
    tell("step 2 of 3: installing Docling (about 400 MB)…");
    await runHidden(uv, ["venv", "--python", "3.12", "--allow-existing", path.join(HOME, "env")], uvEnv);
    const watch = setInterval(() => tell(`step 2 of 3: installing Docling: ${Math.round(size(store) / 1e6)} MB written`), 4000);
    try {
      await runHidden(uv, ["pip", "install", "--python", PY, "--require-hashes", "--only-binary", ":all:", "-r", path.join(DATA_DIR, "docling", "requirements.txt")], uvEnv);
    } finally {
      clearInterval(watch);
    }
    let shown = -1;
    await fetchFiles([...MODEL_FILES, ...KIND_FILES], MODELS, "Docling", (p) => p !== shown && tell(`step 3 of 3: the reading models (410 MB): ${(shown = p)}%`));
    tell("last check…");
    await runHidden(PY, ["-I", path.join(DATA_DIR, "docling", "reader.py"), "--check"], readerEnv());
    fs.writeFileSync(READY, JSON.stringify({ version: VERSION }));
    fs.rmSync(store, { recursive: true, force: true });
    tell("installed");
  } finally {
    fs.rmSync(lock, { force: true });
  }
}

/** Installs Docling (once at a time); goes on in the background when nobody waits for it. */
export function installDocling(onStatus?: Status): Promise<void> {
  fs.rmSync(OFF, { force: true });
  if (isReady()) return Promise.resolve();
  if (onStatus) {
    listeners.add(onStatus);
    if (step && installing) onStatus(step);
  }
  installing ??= doInstall()
    .then(() => { failed = ""; }, (e) => {
      failed = e instanceof Error ? e.message : String(e);
      throw e;
    })
    .finally(() => (installing = null));
  // Also when nobody waits for it, a failure must not stop Nabih.
  installing.catch(() => {});
  return installing.finally(() => onStatus && listeners.delete(onStatus));
}

/** Takes Docling off the computer; PDF files are then read by the quick reader. */
export async function removeDocling() {
  if (installing) throw new Error("Docling is being installed: try again when it is finished");
  stop();
  await new Promise((r) => setTimeout(r, 500));
  removeCard(HOME);
  for (const d of ["env", "python", "tools", "models", "download", "read", "ready.json"]) fs.rmSync(path.join(HOME, d), { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  fs.mkdirSync(HOME, { recursive: true });
  fs.writeFileSync(OFF, "");
}

// ------------------------------------------------------------------ the reader
interface Job { onLine: (m: any) => void }
let proc: { p: ChildProcess; ready: Promise<void>; jobs: Map<string, Job>; /** With the libraries of the card. */ card: boolean } | null = null;
let idle: NodeJS.Timeout | undefined;
const readerEnv = () => ({ NABIH_DOCLING_MODELS: MODELS, HF_HUB_OFFLINE: "1", TRANSFORMERS_OFFLINE: "1", HF_HOME: path.join(HOME, "hf"), OMP_NUM_THREADS: String(Math.max(2, Math.min(8, os.cpus().length - 1))) });

function stop() {
  proc?.p.kill();
  proc = null;
}
const place = (): Place => ({ home: HOME, python: PY, uv: path.join(HOME, "tools", WIN ? "uv.exe" : "uv"), reader: path.join(DATA_DIR, "docling", "reader.py"), env: () => env(readerEnv()) as Record<string, string> });
/** Docling on the graphics card: its state, its installation, its removal. */
export const doclingCard = {
  state: () => cardState(HOME),
  install: (anyway = false) => (isReady() ? installCard(place(), anyway).then(stopIdle) : Promise.reject(new Error("install Docling first"))),
  remove: async () => {
    if (proc?.jobs.size) throw new Error("Docling is reading a file: try again when it is finished");
    stop();
    await new Promise((r) => setTimeout(r, 500));
    removeCard(HOME);
  },
};
/** A PDF was attached: Docling gets ready while the question is written. */
export function warmDocling() {
  if (proc || !isReady() || fs.existsSync(OFF) || os.freemem() < 2.5e9) return;
  const r = reader();
  r.ready.then(() => r.p.stdin!.write('{"warm":true}\n'), () => {});
  clearTimeout(idle);
  (idle = setTimeout(stop, 180_000)).unref();
}
/** What it holds on the card is given back before the chat model answers. */
function leaveCard(r: NonNullable<typeof proc>) {
  if (!r.card || r.jobs.size || proc !== r) return;
  const id = "free";
  return new Promise<void>((ok) => {
    const end = () => (clearTimeout(t), r.jobs.delete(id), ok()), t = setTimeout(end, 4000);
    r.jobs.set(id, { onLine: end });
    r.p.stdin!.write('{"id":"free","free":true}\n');
  });
}
process.on("exit", stop);

function reader() {
  if (proc) return proc;
  const card = cardFolder(HOME);
  const p = spawn(PY, ["-I", path.join(DATA_DIR, "docling", "reader.py")], { env: env({ ...readerEnv(), ...(card ? { NABIH_DOCLING_CARD: card } : {}) }), cwd: HOME, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const jobs = new Map<string, Job>();
  let last = "";
  let up: () => void = () => {}, down: (e: Error) => void = () => {};
  const ready = new Promise<void>((ok, no) => ([up, down] = [ok, no]));
  ready.catch(() => {});
  const me = (proc = { p, ready, jobs, card: Boolean(card) });
  p.stderr!.on("data", (d) => (last = (last + d).slice(-1500)));
  p.stdin!.on("error", () => {});
  readline.createInterface({ input: p.stdout! }).on("line", (l) => {
    let m: any;
    try { m = JSON.parse(l); } catch { return; }
    if (m.ready) up();
    else jobs.get(m.id)?.onLine(m);
  });
  const end = (why: unknown) => {
    if (proc === me) proc = null;
    const e = `Docling stopped${why instanceof Error ? `: ${why.message}` : ""}. ${last.trim().split("\n").pop()?.slice(0, 200) ?? ""}`;
    down(new Error(e));
    for (const j of [...jobs.values()]) j.onLine({ error: e });
  };
  p.on("exit", end);
  p.on("error", end);
  return me;
}

/** The same content is the same file, wherever it is. */
const keys = new Map<string, string>();
/** Each conversation reads its files itself (the id of its board): a new one never gets what an older one has read. */
export const readFor = new AsyncLocalStorage<string>();
export const reads = () => readFor.getStore() ?? "";
/** "Scan it again": what this conversation has read of the file is forgotten. */
export const forgetReading = (p: string) => fs.rmSync(folderOf(p), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
function folderOf(p: string) {
  const s = fs.statSync(p);
  const id = `${p}|${s.mtimeMs}|${s.size}`;
  let k = keys.get(id);
  if (!k) {
    k = crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex").slice(0, 32);
    if (keys.size > 500) keys.clear();
    keys.set(id, k);
  }
  return path.join(CACHE, reads() ? `${k}-${crypto.createHash("sha256").update(reads()).digest("hex").slice(0, 12)}` : k);
}

/** The pages of this PDF that Docling has already read. */
export function doclingPages(p: string): Map<number, PdfPage> {
  const out = new Map<number, PdfPage>();
  if (!fs.existsSync(CACHE) || fs.existsSync(OFF)) return out;
  try {
    const dir = folderOf(p);
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      const m = /^(\d+)\.json$/.exec(f);
      if (!m) continue;
      const pg = JSON.parse(fs.readFileSync(path.join(dir, f), "utf-8")) as PdfPage;
      // The charts that a model read afterwards (pdfFigures.ts).
      for (const b of pg.blocks) if (b.type === "picture" && b.file && !b.chart?.exact && fs.existsSync(`${b.file}.json`)) Object.assign(b, JSON.parse(fs.readFileSync(`${b.file}.json`, "utf-8")));
      out.set(Number(m[1]), pg);
    }
  } catch { /* the other reader reads it */ }
  return out;
}

/** The files read long ago are forgotten. */
function tidy() {
  try {
    const all = fs.readdirSync(CACHE).map((d) => ({ d, at: fs.statSync(path.join(CACHE, d)).mtimeMs })).sort((a, b) => b.at - a.at);
    for (const { d } of all.slice(150)) dropDir(path.join(CACHE, d));
  } catch { /* another time */ }
}

/** Quick work of the reader in its own short process: no Docling, no memory kept. */
export function readerOnce(job: object): Promise<any> {
  return new Promise((ok, no) => {
    const p = spawn(PY, ["-I", path.join(DATA_DIR, "docling", "reader.py"), "--once"], { env: env(readerEnv()), cwd: HOME, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], timeout: 120_000 });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err = (err + d).slice(-600)));
    p.stdin.on("error", () => {});
    p.on("error", no);
    p.on("close", (code) => { try { if (code) throw 0; ok(JSON.parse(out.trim().split("\n").pop()!)); } catch { no(new Error(err.trim().split("\n").pop() || `stopped (${code})`)); } });
    p.stdin.end(JSON.stringify(job));
  });
}
/** Its pages that are scans, also those with a text hidden behind the picture by the scanner: that text is often wrong. */
export async function scansIn(p: string): Promise<number[]> {
  if (!isReady() || !/\.pdf$/i.test(p)) return [];
  const file = path.join(folderOf(p), "scans.json");
  try { return JSON.parse(fs.readFileSync(file, "utf-8")); } catch { /* not asked yet */ }
  const list: number[] | null = await readerOnce({ scans: p }).then((r) => r.scans ?? null, () => null);
  // Not known: asked again the next time.
  if (!list) return [];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(list));
  return list;
}

/** By how many degrees, clockwise, each page (from 1) must be turned to be read; null when nothing says it. */
export async function pagesLying(p: string, pages: number[], onStatus?: Status): Promise<Record<number, number | null>> {
  const out: Record<number, number | null> = {};
  for (let i = 0; i < pages.length; i += 8) {
    onStatus?.(`Which way up: page ${pages[i]} (${i + 1}/${pages.length})…`);
    Object.assign(out, (await readerOnce({ upright: p, pages: pages.slice(i, i + 8) })).turns);
  }
  return out;
}

let kindsAt = 0;
/** The reader that runs does not know the new model. */
const stopIdle = () => { if (proc && !proc.jobs.size) stop(); };

/** Reads these pages (all when not given) that were not read yet, and keeps them. */
export async function readWithDocling(p: string, o: { pages?: number[]; onStatus?: Status; signal?: AbortSignal } = {}) {
  const have = doclingPages(p), scans = scanOn(), hidden = have.size ? new Set(await scansIn(p)) : new Set<number>();
  // Read less well before: without PaddleOCR-VL, from the wrong text of a scanner, or only its tables. Not when the user has corrected it.
  const less = (g: PdfPage) => !waits(g) && (g.scan ? g.blocks.length > 0 && (!g.by || (g.v ?? 1) < 2 || (g.part && scanBest())) : hidden.has(g.page));
  const again = scans && [...have.values()].some(less) && !(await import("./scanBoard.ts")).corrected(p);
  const pages = o.pages?.filter((n) => !have.has(n) || (again && less(have.get(n)!)));
  if (o.pages && !pages!.length) return readAgain(p, o);
  const dir = folderOf(p);
  fs.mkdirSync(dir, { recursive: true });
  clearTimeout(idle);
  // Installed before pictures were told apart: 16 MB more, one time. Without the internet the rest is read as before.
  if (Date.now() - kindsAt > 10 * 60_000 && !fs.existsSync(path.join(MODELS, KINDS, "model.safetensors"))) {
    kindsAt = Date.now();
    o.onStatus?.("Docling: the model that recognises charts and maps (16 MB, one time)…");
    await fetchFiles(KIND_FILES, MODELS, "Docling", () => {}).then(stopIdle, () => {});
  }
  // Started before the card was chosen, or refused, in the settings.
  if (proc && proc.card !== Boolean(cardFolder(HOME))) stopIdle();
  const { device, why } = await readOn(HOME, o.onStatus);
  const r = reader();
  const id = crypto.randomBytes(6).toString("hex");
  const name = path.basename(p);
  const card = () => r.card && device === "cuda" && !left;
  // Said each time: the two look the same from outside.
  const on = () => (card() ? " on the graphics card" : left || why ? ` on the processor (${left || why})` : "");
  let left = "", died = false, held = 0;
  const began = Date.now();
  o.onStatus?.(`Docling is opening ${name}${on()}…`);
  let done = 0, todo = pages?.length ?? 0;
  try {
    await new Promise<void>((ok, no) => {
      let timer: NodeJS.Timeout;
      // A page takes seconds: when nothing comes for minutes the file is damaged.
      const wait = () => {
        clearTimeout(timer);
        timer = setTimeout(() => (r.p.kill(), no(new Error(`Docling could not read ${name}: it took too long`))), 6 * 60_000);
      };
      const quit = () => (r.p.kill(), no(new Error("stopped")));
      const finish = (e?: Error) => {
        clearTimeout(timer);
        o.signal?.removeEventListener("abort", quit);
        r.jobs.delete(id);
        e ? no(e) : ok();
      };
      if (o.signal?.aborted) return finish(new Error("stopped"));
      o.signal?.addEventListener("abort", quit, { once: true });
      wait();
      r.jobs.set(id, {
        onLine: (m) => {
          wait();
          if (m.error) return (died = !proc), finish(new Error(m.error));
          if (m.left) return (left = String(m.left)), setCardLast(`on the processor: ${m.left}`);
          if (m.done) return (held = Number(m.held) || 0), finish();
          if (m.todo) todo = m.todo;
          for (const pg of (m.pages ?? []) as PdfPage[]) {
            const file = path.join(dir, `${pg.page}.json`);
            fs.writeFileSync(`${file}.new`, JSON.stringify(pg));
            fs.renameSync(`${file}.new`, file);
            done++;
          }
          if (todo > 1 || done) o.onStatus?.(`Docling reads ${name}${on()}: ${done} of ${todo} pages`);
        },
      });
      r.ready.then(() => r.p.stdin!.write(JSON.stringify({ id, path: p, pages, device: r.card ? device : "cpu", folder: path.join(dir, "pictures"), crops: scans }).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) + "\n"), (e) => finish(e));
    });
    if (card()) setCardLast(`on the graphics card, ${done} page${done > 1 ? "s" : ""} in ${((Date.now() - began) / 1000).toFixed(1)} s${held ? `, ${(held / 1024).toFixed(1)} GB of its memory used` : ""}`);
  } catch (e) {
    // The libraries of the card made it stop: read again without them.
    if (!died || !r.card || o.signal?.aborted) throw e;
    cardBroke(e instanceof Error ? e.message.slice(0, 200) : String(e));
    return readWithDocling(p, o);
  } finally {
    await leaveCard(r);
    // Its memory (about 2 GB) is given back.
    if (!r.jobs.size) (idle = setTimeout(stop, 90_000)).unref();
    tidy();
  }
  await readAgain(p, o);
}
/** The scanned pages among them: PaddleOCR-VL reads their texts and tables. When it cannot, what Docling read is there. */
async function readAgain(p: string, o: { pages?: number[]; onStatus?: Status; signal?: AbortSignal }) {
  if (!scanOn()) return;
  const todo = [...doclingPages(p).values()].filter((pg) => waits(pg) && (!o.pages || o.pages.includes(pg.page))), dir = folderOf(p);
  if (!todo.length) return;
  // Docling has done its part: its memory is for the other one.
  stopIdle();
  try {
    await readScans(todo, path.basename(p), (pg) => {
      const file = path.join(dir, `${pg.page}.json`);
      fs.writeFileSync(`${file}.new`, JSON.stringify(pg));
      fs.renameSync(`${file}.new`, file);
    }, o.onStatus, o.signal);
  } catch (e) {
    if (o.signal?.aborted) throw e;
    o.onStatus?.(`PaddleOCR-VL could not read this scan (${e instanceof Error ? e.message : e}): Docling's reading is used`);
  }
  if (o.signal?.aborted) throw new Error("stopped");
}

/** A picture (photo or scan) as a PDF of one page, so that it is read as any other scan. */
export async function pictureAsPdf(from: string, to: string): Promise<void> {
  clearTimeout(idle);
  const r = reader(), id = crypto.randomBytes(6).toString("hex");
  await r.ready;
  try {
    await new Promise<void>((ok, no) => {
      const timer = setTimeout(() => no(new Error("the picture could not be opened: it took too long")), 90_000);
      r.jobs.set(id, { onLine: (m) => { if (m.error) clearTimeout(timer), no(new Error(m.error)); else if (m.done) clearTimeout(timer), ok(); } });
      r.p.stdin!.write(JSON.stringify({ id, path: from, to }).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`) + "\n");
    });
  } finally {
    r.jobs.delete(id);
    if (!r.jobs.size) (idle = setTimeout(stop, 90_000)).unref();
  }
}

/** "3-7, 12" → 3 4 5 6 7 12 */
export function pageList(s: unknown, total: number): number[] {
  const out = new Set<number>();
  for (const m of String(Array.isArray(s) ? s.join(",") : s ?? "").matchAll(/(\d+)(?:\s*(?:-|–|à|to|إلى)\s*(\d+))?/g))
    for (let i = Math.max(1, Number(m[1])); i <= Math.min(total, Number(m[2] ?? m[1])); i++) out.add(i);
  return [...out].sort((a, b) => a - b);
}

/** Pages of a long file read without being asked; the others when they are asked by number, or when the file is converted. */
const FIRST = 30, MOST = 400;

/**
 * Before a tool opens a PDF: Docling reads the pages needed. Never an error: the quick reader is still there.
 * info gives, for each page, how many characters of text it has (read in the separate process).
 */
export async function preparePdf(p: string, o: { pages?: unknown; all?: boolean; /** The result must be exact: the installation is waited for. */ wait?: boolean; info: () => Promise<number[]>; onStatus?: Status; signal?: AbortSignal }): Promise<string> {
  const st = doclingState();
  if (st.status === "off" || st.status === "unsupported") return "";
  let chars: number[];
  try {
    chars = await o.info();
  } catch (e) {
    return `(Docling was not used: ${e instanceof Error ? e.message : e})`;
  }
  if (!chars.length) return "";
  const asked = o.pages ? pageList(o.pages, chars.length) : [];
  const every = chars.map((_, i) => i + 1);
  const pages = asked.length ? asked : o.all ? every.slice(0, o.wait ? every.length : MOST) : every.slice(0, FIRST);
  try {
    if (st.status !== "ready") {
      if (failed && Date.now() - failedAt < 10 * 60_000) return `(Docling could not be installed: ${failed})`;
      const work = installDocling((s) => o.onStatus?.(`Docling, first time only: ${s}`));
      work.catch(() => (failedAt = Date.now()));
      // Without it nothing can be read from a scan: wait. Otherwise the quick reader answers now.
      const scan = pages.filter((n) => chars[n - 1] < 12).length * 2 > pages.length;
      if (!scan && !o.wait) return "(Docling, the exact PDF reader, is being installed in the background; this file was read by the quick reader)";
      if (o.wait) o.onStatus?.("Docling, the exact reader of tables, is being installed (first time only)…");
      await Promise.race([work, new Promise((_, no) => o.signal?.addEventListener("abort", () => no(new Error("stopped")), { once: true }))]);
    }
    // Already being read (put on the board a moment ago): its pages are waited for, not read twice.
    if (busy.has(folderOf(p))) {
      o.onStatus?.(`Docling is reading ${path.basename(p)}…`);
      await Promise.race([busy.get(folderOf(p))!.catch(() => {}), new Promise((_, no) => o.signal?.addEventListener("abort", () => no(new Error("stopped")), { once: true }))]);
    }
    const work = readWithDocling(p, { pages, onStatus: o.onStatus, signal: o.signal });
    const mine = folderOf(p);
    busy.set(mine, work);
    await work.finally(() => busy.get(mine) === work && busy.delete(mine));
    return pages.length < chars.length && !asked.length ? `(${chars.length} pages: Docling read pages 1-${pages.length} exactly; for the others give pages, e.g. "${pages.length + 1}-${Math.min(chars.length, pages.length + 20)}")` : "";
  } catch (e) {
    if (o.signal?.aborted) throw e;
    return `(Docling could not read this file: ${e instanceof Error ? e.message : e}. It was read by the quick reader)`;
  }
}
let failedAt = 0;
const busy = new Map<string, Promise<void>>();
