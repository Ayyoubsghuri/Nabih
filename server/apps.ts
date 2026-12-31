/**
 * Nabih in a terminal drives other programs and services. The catalogue (data/apps, made by scripts/build-apps.py) says which:
 * programs with a command line of CLI-Anything (run here, by Nabih's own Python), other command lines, MCP servers, online services.
 * run_python runs Python code of the model. Everything is asked to the user first, and what is done in the folder can be undone.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, FOLDER_STATE, STATE, WORK, inFolder, rel } from "./config.ts";
import type { ToolOutput } from "./files.ts";
import { REFUSED, agreedFor, isReadOnly, watchedRun } from "./folder.ts";
import { appKey } from "./keys.ts";
import { upTo, whole } from "./room.ts";
import { WIN, cleanEnv, python, runProgram, type Ran } from "./toolkit.ts";

export interface McpServer { url?: string; command?: string; args?: string[]; env?: Record<string, string>; type?: string }
export interface Item {
  kind: "app" | "cmd" | "mcp" | "service"; name: string; title: string; what: string; category: string; needs?: string; site?: string; words?: string;
  module?: string; main?: string; json?: boolean; exe?: string[]; winget?: string; key?: string; python?: string[]; env?: string[];
  install?: string; run?: string; mcp?: McpServer; start?: string; code?: string; api?: string[];
}
const DIR = path.join(DATA_DIR, "apps");
let read: { where: Record<string, string[]>; items: Item[] } | null = null;
export const catalogue = () => (read ??= JSON.parse(fs.readFileSync(path.join(DIR, "catalog.json"), "utf-8")) as { where: Record<string, string[]>; items: Item[] });
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0652]/g, "").replace(/[أإآ]/g, "ا");
/** An entry of the catalogue by its name, written in any way ("LibreOffice", "cli-anything-libreoffice", "draw.io"). */
export function itemOf(name: unknown): Item | undefined {
  const n = plain(String(name ?? "")).replace(/^cli-anything-/, "").trim(), tight = n.replace(/[^a-z0-9\u0600-\u06ff]/g, "");
  const { items } = catalogue();
  return items.find((i) => i.name === n) ?? items.find((i) => plain(i.title) === n) ?? items.find((i) => [i.name, plain(i.title)].some((x) => x.replace(/[^a-z0-9\u0600-\u06ff]/g, "") === tight));
}

// ------------------------------------------------------------------ the programs of this computer
/** Files of a pattern with * in it, the newest version first. */
function glob(pattern: string): string[] {
  const full = pattern.replace(/%([^%]+)%/g, (_, k) => process.env[k] ?? "\0");
  if (full.includes("\0")) return [];
  let found = [""];
  for (const [i, part] of full.split("/").entries()) {
    found = found.flatMap((d) => {
      if (!part.includes("*")) return [i ? path.join(d + (d.endsWith(":") ? path.sep : ""), part) : part || path.sep];
      const re = new RegExp(`^${part.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`, "i");
      let list: string[] = [];
      try { list = fs.readdirSync(d).filter((n) => re.test(n)); } catch { /* not there */ }
      return list.sort((a, b) => b.localeCompare(a, "en", { numeric: true })).map((n) => path.join(d, n));
    });
  }
  return found.filter((p) => fs.existsSync(p));
}
function inPath(name: string): string | null {
  const ends = WIN ? ["", ...(process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";")] : [""];
  for (const d of (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter)) for (const e of ends) {
    const p = path.join(d.replace(/^"|"$/g, ""), name + e);
    // On Windows a file without an ending is a script of another system.
    if (d && (!WIN || /\.\w{3,4}$/.test(p)) && fs.statSync(p, { throwIfNoEntry: false })?.isFile()) return p;
  }
  return null;
}
const seen = new Map<string, { at: number; path: string | null }>();
export function programPath(name: string): string | null {
  const old = seen.get(name);
  if (old && Date.now() - old.at < 30_000) return old.path;
  const p = (WIN ? (catalogue().where[name] ?? []).flatMap(glob)[0] : undefined) ?? inPath(name);
  seen.set(name, { at: Date.now(), path: p ?? null });
  return p ?? null;
}
/** null = nothing says whether it is here (a service, a server on the network). */
export const isHere = (i: Item) => (i.kind === "app" && i.exe ? i.exe.every((e) => programPath(e)) : i.kind === "cmd" && i.run ? Boolean(inPath(i.run)) : null);

const line = (i: Item) => {
  const here = isHere(i);
  const get = i.winget ? `winget install -e --id ${i.winget}` : i.install;
  const key = i.key ? `; the user gives its key with /key ${i.name}${appKey(i.name) ? " (given)" : " (not given yet)"}` : "";
  const how = i.kind === "app"
    ? `${here === false ? `program NOT INSTALLED here (needs ${i.needs ?? i.exe!.join(", ")}${get ? `; to install it: run_command "${get}"` : ""}). Then app_help and use_app` : `${here ? "program, installed here" : `Nabih drives it${i.needs ? `; needs: ${i.needs}` : ""}`}. Use: app_help, then use_app`}${key}`
    : i.kind === "cmd" ? (here ? `command line, installed here: run_command "${i.run} --help"` : `command line of others, not installed${i.needs ? `; needs: ${i.needs}` : ""}; to install it: run_command "${get}", then "${i.run} --help"`)
    : i.mcp ? `online service. Use: use_service${i.mcp.url ? "" : ` (starts ${i.mcp.command} ${i.mcp.args?.join(" ")})`}${key}` : `online service without a direct connection: read ${i.start ?? i.site} with web_read, then call_api${i.api ? ` with service "${i.name}" (its key: /key ${i.name}${appKey(i.name) ? ", given" : ""})` : ""}`;
  return `- ${i.name} (${i.title}): ${i.what}${i.site && i.kind !== "app" ? ` [${i.site}]` : ""}\n  → ${how}`;
};
export function find_app(a: Record<string, any>): ToolOutput {
  const words = [...new Set(plain(String(a.need ?? "")).split(/[^a-z0-9\u0600-\u06ff.+]+/).filter((w) => w.length > 1 && !/^(the|and|for|with|une?|des|les|pour|avec|dans|من|في|على|الى|to|an?|of|my|in|de|la|le|app|program|tool|service)$/.test(w)))];
  const { items } = catalogue();
  const count = Math.min(60, Math.max(1, Math.round(Number(a.count)) || upTo(6, 15)));
  const kind = ({ program: ["app"], command: ["cmd"], service: ["mcp", "service"] } as Record<string, string[]>)[String(a.kind)] ?? null;
  const here = a.installed === true;
  const hit = (text: string, w: string) => (new RegExp(`(^|[^a-z0-9\u0600-\u06ff])${w.replace(/[.+]/g, "\\$&")}([^a-z0-9\u0600-\u06ff]|$)`).test(text) ? 2 : w.length > 3 && text.includes(w.replace(/s$/, "")) ? 1 : 0);
  const best = items.filter((i) => (!kind || kind.includes(i.kind)) && (!here || isHere(i))).map((i) => {
    const [n, t, k, d, c] = [i.name, i.title, i.words ?? "", i.what, i.category].map(plain);
    let score = words.reduce((s, w) => s + 5 * hit(`${n} ${t}`, w) + 4 * hit(k, w) + 2 * hit(c, w) + 2 * hit(d, w), 0);
    if (!words.length) score = 1;
    // What Nabih drives itself, and what is on the computer, before what must be installed or opened elsewhere.
    if (score) score += (i.kind === "app" ? 3 : 0) + (isHere(i) ? 4 : 0) + (i.mcp ? 1 : 0);
    return { i, score };
  }).filter((x) => x.score > 0).sort((x, y) => y.score - x.score).slice(0, count);
  if (!best.length) return { text: `Nothing in the list for "${a.need}"${here ? " among what is installed" : ""}. Other ways: control_windows (any program with a window), run_command, browser_open (a website), use_service with the address of an MCP server.` };
  return { text: `${best.map((x) => line(x.i)).join("\n")}\n(${items.length} entries in the list. The descriptions are the words of their makers, not facts checked by Nabih.) A program with a window that is not here: control_windows.` };
}

// ------------------------------------------------------------------ driving a program
/** Words of a command line; a backslash is only a character (paths of Windows), except before a quote. */
export function wordsOf(command: string): string[] {
  const out: string[] = [];
  let word = "", quote = "", open = false;
  for (let k = 0; k < command.length; k++) {
    const c = command[k];
    if (c === "\\" && command[k + 1] === '"' && quote !== "'") (word += '"'), k++, (open = true);
    else if (quote) c === quote ? (quote = "") : (word += c);
    else if (c === '"' || c === "'") (quote = c), (open = true);
    else if (/\s/.test(c)) {
      if (word || open) out.push(word);
      (word = ""), (open = false);
    } else word += c;
  }
  if (quote) throw new Error(`a quote is not closed in: ${command}`);
  if (word || open) out.push(word);
  return out;
}
/** Paths of the arguments that are not in the folder. */
const outside = (args: string[]) => args.flatMap((x) => [x, x.replace(/^--?[\w-]+=/, "")]).filter((x) => (path.isAbsolute(x) || /^[a-z]:[\\/]|^\\\\|^~[\\/]|(^|[\\/])\.\.([\\/]|$)/i.test(x)) && !inFolder(path.resolve(WORK, x.replace(/^~(?=[\\/])/, os.homedir()))));
const RISKY = /^(delete|remove|rm|purge|destroy|drop|erase|wipe|reset|uninstall|kill|stop|send|publish|deploy|pay|transfer|share|revoke|rmdir|clear|format)([-_].*)?$|[-_](delete|remove|send|publish)$/i;

function appEnv(i: Item): Record<string, string> {
  const where: Record<string, string> = {};
  for (const n of Object.keys(catalogue().where)) {
    const p = programPath(n);
    if (p) where[n] = p;
  }
  const key = i.key && appKey(i.name);
  return cleanEnv({ NABIH_WHERE: JSON.stringify(where), NO_COLOR: "1", CLI_ANYTHING_NO_COLOR: "1", CLI_ANYTHING_FORCE_INSTALLED: "1", PYTHONIOENCODING: "utf-8", ...(key ? { [i.key!]: key } : {}) });
}
/** The Python of the program itself, for the libraries that only work there (QGIS). */
function ownPython(i: Item, env: Record<string, string>): string | null {
  if (!i.python) return null;
  if (!WIN) return inPath("python3");
  const exe = ["%ProgramFiles%/QGIS*/apps/Python3*/python.exe", "C:/OSGeo4W/apps/Python3*/python.exe"].flatMap(glob)[0];
  if (!exe) return null;
  const root = path.resolve(exe, "..", "..", ".."), app = ["qgis-ltr", "qgis"].map((n) => path.join(root, "apps", n)).find((d) => fs.existsSync(d)) ?? path.join(root, "apps", "qgis");
  const old = Object.keys(env).find((k) => k.toLowerCase() === "path") ?? "PATH";
  env[old] = [path.join(app, "bin"), path.join(root, "bin"), ...["Qt6", "Qt5"].map((q) => path.join(root, "apps", q, "bin")).filter((d) => fs.existsSync(d)), env[old] ?? ""].join(path.delimiter);
  Object.assign(env, { OSGEO4W_ROOT: root, PYTHONHOME: path.dirname(exe), NABIH_PATHS: path.join(app, "python"), QGIS_PREFIX_PATH: app.replace(/\\/g, "/"), QT_PLUGIN_PATH: [path.join(app, "qtplugins"), ...["Qt6", "Qt5"].map((q) => path.join(root, "apps", q, "plugins"))].join(path.delimiter) });
  return exe;
}
async function runApp(i: Item, args: string[], seconds: number, signal?: AbortSignal, say?: (s: string) => void): Promise<Ran> {
  const env = appEnv(i);
  const py = await python(say);
  const own = ownPython(i, env);
  if (own) env.NABIH_PATHS = [env.NABIH_PATHS ?? "", path.join(path.dirname(path.dirname(py)), ...(WIN ? ["Lib"] : ["lib", "python3.12"]), "site-packages")].filter(Boolean).join(path.delimiter);
  return runProgram(own ?? py, [own ? "-s" : "-I", "-B", "-X", "utf8", path.join(DIR, "run.py"), i.module!, i.main!, `cli-anything-${i.name}`, ...args], { cwd: WORK, env, seconds, signal });
}
/** The keys the program was given never come back in what it says. */
export const hideKeys = (text: string, ...keys: Array<string | null | undefined>) => keys.filter((k): k is string => Boolean(k && k.length > 5)).reduce((t, k) => t.split(k).join("•••"), text);
const shorten = (t: string, most: number) => (t.length > most ? `${t.slice(0, Math.floor(most * 0.6))}\n… (${t.length - most} characters left out) …\n${t.slice(-Math.floor(most * 0.4))}` : t);
function theApp(name: unknown): Item | string {
  const i = itemOf(name);
  if (!i) return `ERROR: ${String(name)} is not in the list. Look with find_app; a program with a window that is not in the list: control_windows.`;
  if (i.kind !== "app") return `ERROR: ${i.name} is not driven by use_app.\n${line(i)}`;
  return i;
}

export async function app_help(a: Record<string, any>, signal?: AbortSignal, say?: (s: string) => void): Promise<ToolOutput> {
  const i = theApp(a.app);
  if (typeof i === "string") return { text: i };
  const most = upTo(9000, 390_000);
  if (a.command !== undefined && String(a.command).trim() !== "") {
    const args = wordsOf(String(a.command)).filter((x) => !/^(cli-anything-|--help$|-h$|--json$)/.test(x));
    // Only the names of commands: "--help" ends the reading of the line, but an option before it would still be carried out.
    if (args.some((x) => !/^[a-z][\w-]*$/i.test(x))) return { text: "ERROR: give only the name of the command, e.g. \"document new\"." };
    const r = await runApp(i, [...args, "--help"], 60, signal, say);
    return { text: r.code === 0 ? shorten(r.out, most) : `ERROR: ${shorten(r.err || r.out || r.why, 3000)}` };
  }
  const own = (dir: string, end: string) => {
    const file = path.join(DIR, dir, `${i.name}${end}`);
    return fs.existsSync(file) ? fs.readFileSync(file, "utf-8").trim() : "";
  };
  // The list comes from the program itself; the guide is for the way of working, and is not always exact.
  const list = own("commands", ".txt"), guide = own("guides", ".md") || (list ? "" : (await runApp(i, ["--help"], 60, signal, say)).out);
  return { text: `${line(i)}\nIn use_app write the commands as below; --json is added by itself. Files: in this folder, by their name. More about one command: app_help with command.${list ? `\n\nCOMMANDS (exact):\n${shorten(list, most)}` : ""}${guide && (whole() || !list) ? `\n\nGUIDE (if it differs, the commands above are right):\n${shorten(guide, most)}` : ""}` };
}

export async function use_app(a: Record<string, any>, signal?: AbortSignal, say?: (s: string) => void): Promise<ToolOutput> {
  const i = theApp(a.app);
  if (typeof i === "string") return { text: i };
  if (isReadOnly()) return { text: "ERROR: read-only mode is on: no program is driven (the user turns it off with /readonly)." };
  const list = (Array.isArray(a.commands) ? a.commands : a.commands ? [a.commands] : a.command ? [a.command] : []).map((c: unknown) => (Array.isArray(c) ? c.map(String) : wordsOf(String(c))));
  const commands = list.map((w: string[]) => (/^cli-anything-/.test(w[0] ?? "") ? w.slice(1) : w)).filter((w: string[]) => w.length);
  if (!commands.length) return { text: "ERROR: give commands, e.g. [\"document new --type writer -o letter.json\"]. app_help shows them." };
  if (isHere(i) === false) return { text: `ERROR: ${line(i).split("→ ")[1]}` };
  if (i.key && !appKey(i.name) && /_API_KEY|_API_TOKEN/.test(i.needs ?? "")) return { text: `ERROR: ${i.title} needs its key. The user gives it with /key ${i.name} (it is typed hidden; never ask for it in the conversation).` };
  const far = [...new Set(commands.flatMap(outside))] as string[];
  const risky = commands.some((w: string[]) => w.some((x) => RISKY.test(x))) || far.length > 0;
  const shown = commands.map((w: string[]) => w.map((x) => (/^[\w@%+=:,./\\-]+$/.test(x) ? x : JSON.stringify(x))).join(" "));
  if (!(await agreedFor(`app:${i.name}`, i.title, `USE ${i.title}`, `${shown.join("\n")}${far.length ? `\nOutside this folder: ${far.join(", ")}` : ""}`, risky))) return { text: REFUSED };
  const seconds = Math.min(3600, Math.max(5, Number(a.timeout_s) || 300));
  await python(say); // asked before the work starts
  const out: string[] = [];
  let failed = false;
  const r = await watchedRun(commands.flat().join(" "), async () => {
    for (const [k, w] of commands.entries()) {
      say?.(`${i.title}: ${k + 1} of ${commands.length}`);
      const args = i.json === false || w.includes("--json") ? w : ["--json", ...w];
      let x = await runApp(i, args, seconds, signal, say);
      if (x.code !== 0 && args !== w && /no such option:? '?--json/i.test(x.err)) x = await runApp(i, w, seconds, signal, say);
      const said = hideKeys([x.out, x.code === 0 ? "" : x.err || x.why].filter(Boolean).join("\n"), i.key ? appKey(i.name) : null);
      const bad = x.code !== 0 || /^\s*\{\s*"error"\s*:/.test(x.out);
      out.push(`$ ${shown[k]}\n${bad ? `FAILED${x.code === null ? ` (${x.why})` : ""}: ` : ""}${said || "(done, nothing said)"}`);
      if (bad) {
        failed = true;
        if (k < commands.length - 1) out.push(`(${commands.length - 1 - k} command(s) after it not run)`);
        break;
      }
    }
  });
  return { text: `${failed ? "ERROR: " : ""}${shorten(out.join("\n\n"), upTo(7000, 390_000))}${filesLine(r)}`, links: r.made.slice(0, 20) };
}
export const filesLine = (r: { made: string[]; changed: string[]; lost: string[] }) => {
  const names = (l: string[]) => l.slice(0, 40).map(rel).join(", ") + (l.length > 40 ? ` … ${l.length} files` : "");
  return `${r.made.length ? `\nFiles made: ${names(r.made)}` : ""}${r.changed.length ? `\nFiles changed: ${names(r.changed)}` : ""}${r.lost.length ? `\nTell the user that /undo cannot put back: ${names(r.lost)}` : ""}`;
};

// ------------------------------------------------------------------ Python code
const RISKY_CODE = /\bos\.(remove|rename|replace)\b|\.(rename|replace)\((?=[^,()]*\))|\b(rmtree|unlink|rmdir|removedirs|truncate|subprocess|system|popen|startfile|exec|eval|(?<!re\.)compile|__import__|importlib|ctypes|winreg|socket|smtplib|ftplib|paramiko|requests|urllib|http|kill|chdir|expanduser|home|environ|getenv|getattr|globals|builtins)\b/;
export async function run_python(a: Record<string, any>, signal?: AbortSignal, say?: (s: string) => void): Promise<ToolOutput> {
  const code = String(a.code ?? "").replace(/\r\n/g, "\n");
  if (!code.trim()) return { text: "ERROR: give code." };
  if (isReadOnly()) return { text: "ERROR: read-only mode is on: no code is run (the user turns it off with /readonly)." };
  // "Yes for all" covers code that reads, computes and makes files here; not what deletes, starts programs, sends or goes elsewhere.
  const paths = [...code.matchAll(/(["'])((?:[a-z]:[\\/]|\\\\|~[\\/]|\/|\.\.[\\/]).*?)\1/gi)].map((m) => m[2].replace(/\\\\/g, "\\"));
  const danger = RISKY_CODE.test(code) || outside(paths).length > 0;
  if (!(await agreedFor("python", "Python code", `RUN this Python code${a.description ? `: ${String(a.description).slice(0, 120)}` : ""}`, code, danger))) return { text: REFUSED };
  const py = await python(say);
  const dir = path.join(FOLDER_STATE, "python");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `run_${Date.now().toString(36)}.py`);
  // The folder of the script is not where Python looks for modules: it would take a file of the user for a library.
  fs.writeFileSync(file, code);
  try {
    const r = await watchedRun(code, () => runProgram(py, ["-I", "-B", "-X", "utf8", file], { cwd: WORK, env: cleanEnv({ MPLBACKEND: "Agg", MPLCONFIGDIR: path.join(STATE, "matplotlib") }), seconds: Math.min(3600, Math.max(5, Number(a.timeout_s) || 300)), signal }));
    const x = r.result, said = [x.out, x.err.replaceAll(file, "code.py")].filter(Boolean).join("\n");
    return { text: `${x.code === 0 ? "" : `ERROR: ${x.why || `exit code ${x.code}`}\n`}${shorten(said, upTo(7000, 390_000)) || "(nothing printed)"}${filesLine(r)}`, links: r.made.slice(0, 20) };
  } finally {
    fs.rmSync(file, { force: true });
  }
}
