/**
 * A new conversation starts empty: the files, videos and map layers of the other conversations are not shown to it, not searched and not
 * opened, unless the user names one in full. Each file has its conversations (owners.json). In a terminal the folder is the user's: nothing is hidden.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import path from "node:path";
import { CLI, FOLDER_STATE, OUT, STATE, UPLOADS, WORK, safeName, workPath } from "./config.ts";

interface Mine { conv: string; said: string; start: number; owners: Record<string, string[]> }
const now = new AsyncLocalStorage<Mine>();
const LIST = path.join(STATE, "owners.json"), LAYERS = path.join(STATE, "gis"), VIDEOS = path.join(FOLDER_STATE, "videos");
const key = (p: string) => path.relative(WORK, p).replace(/\\/g, "/").normalize("NFC").toLowerCase();
const load = (): Record<string, string[]> => { try { return JSON.parse(fs.readFileSync(LIST, "utf-8")); } catch { return {}; } };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const stateful = (p: string) => p.startsWith(LAYERS + path.sep) || p.startsWith(VIDEOS + path.sep);

function claim(m: Mine, files: string[]) {
  if (!files.length) return;
  // Read again: another conversation may have worked meanwhile.
  const all = load();
  for (const f of files) { const k = key(f), l = (all[k] ??= []); if (!l.includes(m.conv)) l.push(m.conv); }
  m.owners = all;
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(`${LIST}.part`, JSON.stringify(all));
  fs.renameSync(`${LIST}.part`, LIST);
}
/** From here on, this request belongs to `conv`. `said`: all that was written in it; `given`: the files attached to it. Gives back what to call at its end. */
export function ownFiles(conv: string, said: string, given: string[]): () => void {
  if (CLI || !conv) return () => {};
  const m: Mine = { conv, said: said.normalize("NFC").toLowerCase(), start: Date.now() - 1500, owners: load() };
  now.enterWith(m);
  claim(m, given.map((n) => path.join(UPLOADS, path.basename(n))).filter((p) => fs.existsSync(p)));
  return () => {
    const fresh: string[] = [];
    const go = (d: string) => {
      for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) {
        const p = path.join(d, e.name);
        if (e.name.startsWith(".")) continue;
        if (e.isDirectory()) go(p);
        else if ((fs.statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= m.start && seen(m, p)) fresh.push(p);
      }
    };
    try { for (const d of [UPLOADS, OUT, LAYERS, VIDEOS]) go(d); claim(m, fresh); } catch (e) { console.error("owners of the files:", e); }
  };
}
function seen(m: Mine, p: string): boolean {
  const owners = m.owners[key(p)];
  if (owners?.includes(m.conv)) return true;
  // Named in this conversation, whole: "votes 2025.xlsx"; a layer by its name.
  const name = (p.startsWith(LAYERS + path.sep) ? path.parse(p).name : path.basename(p)).normalize("NFC").toLowerCase();
  if (name.length > 2 && m.said.includes(name) && new RegExp(`(?<![\\p{L}\\p{N}_-])${esc(name)}(?![\\p{L}\\p{N}_-])`, "u").test(m.said)) return true;
  // Made just now, by the tools of this request.
  return !owners && (fs.statSync(p, { throwIfNoEntry: false })?.mtimeMs ?? Infinity) >= m.start;
}
/** Can the conversation that asks see this file? */
export function isMine(p: string): boolean {
  const m = now.getStore();
  if (!m) return true;
  const full = path.resolve(p);
  if (!stateful(full) && ![UPLOADS, OUT].some((d) => full.startsWith(d + path.sep))) return true;
  return seen(m, full);
}
const READS = new Set(["path", "paths", "file", "files", "image", "images", "source", "sources", "other", "path1", "path2", "file1", "file2"]);
/** The file of another conversation that a tool was asked to open, if any. */
export function notMine(args: Record<string, unknown>): string {
  if (!now.getStore()) return "";
  for (const [k, v] of Object.entries(args)) if (READS.has(k)) for (const x of Array.isArray(v) ? v : [v]) if (typeof x === "string" && x && x.length < 400) {
    try { const p = workPath(x); if (fs.statSync(p, { throwIfNoEntry: false })?.isFile() && !isMine(p)) return x; } catch { /* the tool says what is wrong */ }
  }
  return "";
}
const EXT: Record<string, string> = { write_report: ".docx", create_document: ".docx", create_spreadsheet: ".xlsx", create_presentation: ".pptx" };
/** A new document never takes the place of one made in another conversation: "report 2.docx". */
export function freeName(tool: string, args: Record<string, unknown>): Record<string, unknown> {
  const m = now.getStore(), ext = EXT[tool], k = ["filename", "name", "path"].find((x) => typeof args[x] === "string" && String(args[x]).trim());
  if (!m || !ext || !k) return args;
  const taken = (p: string) => fs.existsSync(p) && !m.owners[key(p)]?.includes(m.conv) && (Boolean(m.owners[key(p)]?.length) || !seen(m, p));
  const { name, ext: given } = path.parse(path.basename(String(args[k]).trim())), known = /^\.(docx|xlsx|pptx|pdf|csv|md|txt|html)$/i.test(given);
  const stem = known ? name : name + given, end = known ? given : ext;
  if (!taken(path.join(OUT, safeName(stem + end)))) return args;
  let n = 2;
  while (fs.existsSync(path.join(OUT, safeName(`${stem} ${n}${end}`)))) n++;
  return { ...args, [k]: `${stem} ${n}${known ? given : ""}` };
}
