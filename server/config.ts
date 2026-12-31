import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Project root (folder with data/ and dist/). The desktop app sets NABIH_ROOT. */
export const ROOT = process.env.NABIH_ROOT ? path.resolve(process.env.NABIH_ROOT) : path.resolve(here, "..");
export const DATA_DIR = path.join(ROOT, "data");

/** Work folder: uploads and generated files live here. Override with NABIH_WORK_DIR. */
export const WORK = path.resolve(ROOT, process.env.NABIH_WORK_DIR || "travail");
/** Nabih in a terminal ("nabih" typed in a folder): that folder is the work folder, and files are made directly in it. */
export const CLI = process.env.NABIH_TERMINAL === "1";
export const UPLOADS = CLI ? WORK : path.join(WORK, "uploads");
export const OUT = CLI ? WORK : path.join(WORK, "resultats");
/** What Nabih keeps for itself (memory, models, news). In a terminal it stays in Documents\\Nabih, not in the user's folder. */
export const STATE = CLI && process.env.NABIH_STATE_DIR ? path.resolve(process.env.NABIH_STATE_DIR) : path.join(WORK, ".nabih");
/** What it keeps about this work folder (videos made, changes to undo). */
export const FOLDER_STATE = CLI ? path.join(STATE, "folders", crypto.createHash("sha1").update(process.platform === "win32" ? WORK.toLowerCase() : WORK).digest("hex").slice(0, 16)) : STATE;
/** Excel copies of the tables of Word and PDF files. */
const TABLES = "~tables/";
export const TABLES_DIR = CLI ? path.join(FOLDER_STATE, "tables") : path.join(OUT, ".tables");

/** Data the user chose to keep for the next conversations. */
const SAVED = "~data/";
export const SAVED_DIR = path.join(STATE, "data");

export const OLLAMA_HOST = (process.env.OLLAMA_HOST_URL || process.env.OLLAMA_HOST || "http://127.0.0.1:11434")
  .replace(/^(?!https?:\/\/)/, "http://")
  .replace(/\/+$/, "")
  // `ollama serve` accepts 0.0.0.0 as a bind address, but clients must use a real address.
  .replace("://0.0.0.0", "://127.0.0.1");
/** The model to start with, if one is set in the settings file. Otherwise the user chooses: Nabih imposes none. */
export const MODEL = (process.env.NABIH_MODEL || "").trim();
export const NUM_CTX = Number(process.env.NABIH_NUM_CTX || 32768);
export const MAX_STEPS = Number(process.env.NABIH_MAX_STEPS || 20);
/** Claude, ChatGPT and Grok do not lose their way in a long work. */
export const API_STEPS = Number(process.env.NABIH_MAX_STEPS || 100);
export const PORT = Number(process.env.PORT || 3000);

export function ensureWorkDirs() {
  for (const dir of [WORK, UPLOADS, OUT]) fs.mkdirSync(dir, { recursive: true });
}

/** Pictures of the Word files opened in the side panel. */
export const PREVIEW_DIR = path.join(FOLDER_STATE, "preview");

/** Is it the work folder or something inside it? (On Windows C:\\A and c:\\a are the same; a folder can also be a whole drive.) */
export function inFolder(p: string): boolean {
  const r = path.relative(WORK, p);
  return r !== ".." && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r);
}

/** Resolve a path given by the model or the user, refusing anything outside the work folder. */
export function workPath(p: string): string {
  let cleaned = String(p ?? "").trim();
  if (cleaned.startsWith(SAVED)) return path.join(SAVED_DIR, path.basename(cleaned));
  if (CLI) {
    cleaned = cleaned.replace(/^["'](.*)["']$/, "$1");
    if (cleaned.startsWith(TABLES)) return path.join(TABLES_DIR, path.basename(cleaned));
    if (path.isAbsolute(cleaned) && cleaned !== path.sep && inFolder(cleaned)) return path.resolve(cleaned);
    // Habits of the desktop version: uploads/x is x here.
    const m = /^[/\\]*(uploads|resultats)[/\\](.+)$/.exec(cleaned);
    if (m && !fs.existsSync(path.join(WORK, m[1]))) cleaned = m[2];
  }
  cleaned = cleaned.replace(/^[/\\]+/, "").replace(/^files[/\\]/, "");
  const resolved = path.resolve(WORK, cleaned);
  if (!inFolder(resolved)) {
    throw new Error(`path outside the work folder: ${p}`);
  }
  // The API keys of the user, the keys of the phone, when the folder is the one of the user: never read, never changed.
  if (/^\.nabih-(keys|phone)\.json/i.test(path.basename(resolved))) throw new Error("this file is private");
  return resolved;
}

/** Path relative to the work folder, with forward slashes (used in links and tool results). */
export function rel(p: string): string {
  if (path.dirname(p) === SAVED_DIR) return SAVED + path.basename(p);
  if (CLI && path.dirname(p) === TABLES_DIR) return TABLES + path.basename(p);
  return path.relative(WORK, p).split(path.sep).join("/");
}

/** Public URL of a file in the work folder (served by the Express server). */
export function fileUrl(p: string): string {
  return "/files/" + rel(p).split("/").map(encodeURIComponent).join("/");
}

export function safeName(s: unknown): string {
  // A name given with its folder: "resultats/a.pdf" is a.pdf in that folder, not resultats_a.pdf.
  const name = CLI ? String(s ?? "") : String(s ?? "").replace(/^\s*(?:\.?[\\/])?(?:resultats|uploads)[\\/]+/i, "");
  return name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_").trim() || "vide";
}

/** A folder of ours that is no longer needed. Windows may still hold a file of it (an antivirus, a program that is closing): then it stays, and nothing fails for that. */
export function dropDir(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch { /* the system empties its temporary folder */ }
}
