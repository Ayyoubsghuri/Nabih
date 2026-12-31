/**
 * "My tools": the Python scripts the user puts in a folder of this computer. Nabih reads what each one says it does and what it
 * asks for, and uses it like its own tools. They stay here: nothing of them is in Nabih itself. A script can do anything on the
 * computer, so the user reads it and says yes before its first run, and again when it has changed.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CLI, DATA_DIR, OUT, STATE, WORK, rel, workPath } from "./config.ts";
import { CONTROL_DECLARATIONS, skills } from "./control.ts";
import { studioFileFor, type ToolOutput } from "./files.ts";
import { REFUSED, agreed, isReadOnly, watchedRun } from "./folder.ts";
import { upTo } from "./room.ts";
import { savedServers } from "./services.ts";
import { cleanEnv, libraries, python, runProgram } from "./toolkit.ts";

/** Beside the state folder, where the user finds it: Documents\Nabih\my-tools. */
export const MY_TOOLS = process.env.NABIH_TOOLS_DIR || (CLI && !process.env.NABIH_STATE_DIR ? path.join(STATE, "my-tools") : path.join(path.dirname(STATE), "my-tools"));
const CHOICES = path.join(STATE, "my-tools.json");
type Choices = Record<string, { ok?: string; off?: boolean }>;
const choices = (): Choices => { try { return JSON.parse(fs.readFileSync(CHOICES, "utf-8")) ?? {}; } catch { return {}; } };
function choose(file: string, c: Choices[string]) {
  const all = choices();
  all[file] = { ...all[file], ...c };
  fs.mkdirSync(STATE, { recursive: true });
  fs.writeFileSync(CHOICES, JSON.stringify(all, null, 1));
}

// ------------------------------------------------------------------ what a script says of itself
interface Param { name: string; type: any; needed: boolean; about: string }
export interface Mine { name: string; title: string; about: string; file: string; path: string; params: Param[]; run: boolean; needs: string[]; /** Other names the user gives it: "names: price list, liste des prix". */ names: string[]; on: boolean; allowed: boolean }
const STRING = /^[rRuUbBfF]{0,2}("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')/;
const inner = (s: string) => s.replace(/^[rRuUbBfF]{0,2}/, "").replace(/^("""|''')([\s\S]*)\1$/, "$2").replace(/^(["'])([\s\S]*)\1$/, "$2");
/** The text cut at this sign, outside of strings, brackets and comments. Stops at the bracket that closes. */
function parts(code: string, from = 0): { list: string[]; end: number } {
  const list: string[] = [];
  let depth = 0, now = "", i = from;
  while (i < code.length) {
    const s = STRING.exec(code.slice(i, i + 5000)), c = code[i];
    if (s && !/\w/.test(code[i - 1] ?? "")) { now += s[0]; i += s[0].length; continue; }
    if (c === "#") { while (i < code.length && code[i] !== "\n") i++; continue; }
    if (/[([{]/.test(c)) depth++;
    if (/[)\]}]/.test(c) && --depth < 0) break;
    if (c === "," && !depth) { list.push(now); now = ""; } else now += c;
    i++;
  }
  if (now.trim()) list.push(now);
  return { list: list.map((x) => x.trim()), end: i };
}
function typeOf(hint: string, value: string | undefined): any {
  const h = hint.replace(/^Optional\[(.*)\]$/, "$1").replace(/\s*\|\s*None\b|\bNone\s*\|\s*/g, "").trim();
  const choice = /^(?:typing\.)?Literal\[(.*)\]$/s.exec(h);
  if (choice) return { type: "string", enum: parts(choice[1]).list.map(inner) };
  if (/^(list|List|tuple|Tuple|set|Set|Sequence|Iterable)\b/.test(h)) return { type: "array", items: typeOf(/\[(.*?)(,.*)?\]$/s.exec(h)?.[1] ?? "str", undefined) };
  if (/^(dict|Dict|Mapping)\b/.test(h)) return { type: "object" };
  if (h === "int") return { type: "integer" };
  if (h === "float") return { type: "number" };
  if (h === "bool") return { type: "boolean" };
  if (h || value === undefined) return { type: "string" };
  return /^(True|False)$/.test(value) ? { type: "boolean" } : /^-?\d+$/.test(value) ? { type: "integer" } : /^-?\d*\.\d+$/.test(value) ? { type: "number" } : value.startsWith("[") ? { type: "array", items: { type: "string" } } : value.startsWith("{") ? { type: "object" } : { type: "string" };
}
export function readScript(code: string): Pick<Mine, "about" | "params" | "run" | "needs" | "names"> {
  const text = code.replace(/^\ufeff/, "").replace(/\r\n/g, "\n");
  const head = /^(?:[ \t]*(?:#.*)?\n)*/.exec(text)![0];
  const doc = STRING.exec(text.slice(head.length));
  const def = /^(?:async\s+)?def\s+run\s*\(/m.exec(text);
  let params: Param[] = [], own = "";
  if (def) {
    const p = parts(text, def.index + def[0].length);
    own = inner(STRING.exec(text.slice(p.end).replace(/^\)[^\n]*?:[ \t]*(#.*)?\n?\s*/, ""))?.[0] ?? "");
    params = p.list.filter((x) => /^[A-Za-z_]\w*/.test(x) && x !== "self").map((x) => {
      const m = /^(\w+)\s*(?::\s*([^=]+?))?\s*(?:=\s*([\s\S]+))?$/.exec(x), name = m?.[1] ?? /^\w+/.exec(x)![0], value = m?.[3]?.trim();
      return { name, type: typeOf(m?.[2] ?? "", value), needed: value === undefined, about: value === undefined || value === "None" ? "" : `default ${value.slice(0, 60)}` };
    });
  }
  const comments = head.split("\n").map((l) => l.replace(/^\s*#+!?\s?/, "")).filter((l) => l.trim() && !/^(\/usr|\/bin|-\*-|\s*(coding|vim|needs|names|dependencies|requires-python)\b|\/\/\/|["'\]])/.test(l)).join("\n");
  const said = [inner(doc?.[0] ?? ""), own, comments].map((x) => x.trim());
  for (const p of params) {
    const line = new RegExp(`^\\s*(?:[-*]\\s*|:param\\s+(?:\\w+\\s+)?)?${p.name}\\s*(?:\\([^)\\n]*\\))?\\s*:\\s*(.+)$`, "m").exec(said.join("\n"))?.[1];
    if (line) p.about = [line.trim().slice(0, 300), p.about].filter(Boolean).join("; ");
  }
  const lines = `${head}\n${said[0]}\n${own}`;
  const needs = [...(/^[ \t#]*needs[ \t]*:[ \t]*(.+)$/im.exec(lines)?.[1] ?? "").split(/[,\s]+/), ...[.../^#\s*dependencies\s*=\s*\[([\s\S]*?)\]/m.exec(head)?.[1].matchAll(/["']([^"']+)["']/g) ?? []].map((m) => m[1].replace(/\s+/g, ""))].filter(Boolean);
  const names = (/^[ \t#]*names[ \t]*:[ \t]*(.+)$/im.exec(lines)?.[1] ?? "").split(/[,،;]/).map((x) => x.trim()).filter(Boolean).slice(0, 30);
  const about = (said.find(Boolean) ?? "").split("\n").map((l) => l.trim()).filter((l) => !/^(needs|names)\s*:/i.test(l)).join("\n").split(/\n\s*\n|\n(?=\s*(?:args|parameters|returns|:param)\b)/i)[0].replace(/\s+/g, " ").trim().slice(0, 500);
  return { about, params, run: Boolean(def), needs: [...new Set(needs)], names };
}
const slug = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);

/** A script (name.py), or a folder with main.py and what it needs beside it. A name that starts with _ or . is left alone. */
const scripts = () => {
  try {
    return fs.readdirSync(MY_TOOLS, { withFileTypes: true }).filter((d) => !/^[_.]/.test(d.name)).sort((a, b) => a.name.localeCompare(b.name)).flatMap((d) => {
      const p = path.join(MY_TOOLS, d.name, ...(d.isDirectory() ? ["main.py"] : []));
      return /\.py$/i.test(p) && fs.existsSync(p) && fs.statSync(p).size < 2e6 ? [{ file: d.name, path: p }] : [];
    });
  } catch {
    return [];
  }
};
/** All the code of a tool: another line in it, and the user is asked again. */
function print(p: string, file: string) {
  const h = crypto.createHash("sha256").update(fs.readFileSync(p));
  if (!/\.py$/i.test(file)) for (const f of (fs.readdirSync(path.dirname(p), { recursive: true }) as string[]).sort()) {
    const x = path.join(path.dirname(p), f);
    if (!/(^|[\\/])__pycache__([\\/]|$)/.test(f) && fs.statSync(x).isFile() && /\.(py|pyd|dll|exe|so|bat|cmd|ps1|sh|js|zip|whl)$/i.test(f)) h.update(`\0${f}\0`).update(fs.readFileSync(x));
  }
  return h.digest("hex");
}
export function mine(): Mine[] {
  const kept = choices(), used = new Set<string>();
  return scripts().flatMap((s) => {
    try {
      const title = s.file.replace(/\.py$/i, "");
      let name = `my_${slug(title) || crypto.createHash("sha1").update(title).digest("hex").slice(0, 8)}`;
      for (let i = 2; used.has(name); i++) name = `${name.replace(/_\d+$/, "")}_${i}`;
      used.add(name);
      return [{ name, title: title.replace(/[_-]+/g, " "), file: s.file, path: s.path, ...readScript(fs.readFileSync(s.path, "utf-8")), on: !kept[s.file]?.off, allowed: Boolean(kept[s.file]?.ok) && kept[s.file].ok === print(s.path, s.file) }];
    } catch {
      return [];
    }
  });
}

// ------------------------------------------------------------------ for the model
/** The tools of the user, as the model reads them; in the window also the services and the skills, when there are some. */
export function myDeclarations(): any[] {
  const own = mine().filter((t) => t.on).slice(0, 60).map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: `A tool of the user, "${t.title}": ${t.about || "(it does not say what it does)"}`,
      parameters: t.run
        ? { type: "object", properties: Object.fromEntries(t.params.map((p) => [p.name, { ...p.type, ...(p.about ? { description: p.about } : {}) }])), required: t.params.filter((p) => p.needed).map((p) => p.name) }
        : { type: "object", properties: { arguments: { type: "array", items: { type: "string" }, description: "what is written after the name of the script, one by one (empty = nothing)" } }, required: [] },
    },
  }));
  if (CLI) return own;
  const more = (name: string, words: string) => {
    const d = CONTROL_DECLARATIONS.find((t) => t.function.name === name);
    return { ...d, function: { ...d.function, description: `${words} ${d.function.description}` } };
  };
  const servers = Object.keys(savedServers()), saved = skills();
  if (servers.length) own.push(more("use_service", `The user connected: ${servers.slice(0, 40).join(", ")}.`));
  if (saved.length) own.push(more("skill", `Saved: ${saved.slice(0, 40).map((s) => `${s.name} (${s.about.slice(0, 120)})`).join("; ")}.`));
  return own;
}
const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0652]/g, "").replace(/[أإآ]/g, "ا");
const words = (s: string) => new Set(plain(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
/** The words of a name, without the small letters that Arabic joins to them (بالخريطة, للخريطة = خريطة). */
const bare = (w: string) => (/^[\u0600-\u06ff]/.test(w) ? w.replace(/^[وف]?(?:ال|لل|بال|كال|[بلك](?=.{4}))/, "") : w);
const bareWords = (s: string) => new Set(plain(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1).map(bare));
/** Those the user calls by their name, its words in any order: "a video of the shops map" = Shops map video. The one that says most wins. */
export function calledByName(question: string): string[] {
  const q = bareWords(question), hits: Array<{ name: string; words: Set<string> }> = [];
  for (const t of mine()) if (t.on) for (const n of [t.title, ...t.names]) {
    const words = bareWords(n);
    if (words.size && [...words].join("").length > 2 && [...words].every((w) => q.has(w))) hits.push({ name: t.name, words });
  }
  return [...new Set(hits.filter((h) => !hits.some((o) => o.name !== h.name && o.words.size > h.words.size && [...h.words].every((w) => o.words.has(w)))).map((h) => h.name))];
}
/** Is there more to do with what the tool gives: "… then send it", "… and put it in a Word report"? */
export const moreAfter = (question: string) => /\b(then|after that|puis|ensuite|apr[èe]s)\b|(?<!\p{L})(?:و?ثم|(?:و?من )?بعد ذلك|و?من بعد)(?!\p{L})|\b(in|into|to|dans|en|as|and|et|avec|with)\s+(?:(?:a|an|the|un|une|le|la|make|write|fais|cr[ée]e)\s+)*(?:word|pdf|power\s?point|pptx?|docx?|report|rapport|presentation|pr[ée]sentation|slides?)(?![\p{L}])|(?<!\p{L})(?:في|ف|ودير|واكتب|وأنشئ)\s*(?:ملف|تقرير|وورد|عرض|باوربوينت)/iu.test(question);
/** The ones to give from the start: all of a short list, else those whose words are in the request. */
export function mineFor(question: string, declared: string[]): string[] {
  const list = declared.filter((n) => /^my_/.test(n));
  const near = new Set(list);
  if (list.length > 6) {
    const q = words(question);
    for (const t of mine()) if (![...words(`${t.title} ${t.about}`)].some((w) => q.has(w))) near.delete(t.name);
  }
  return [...near];
}

// ------------------------------------------------------------------ running one
export async function runMine(name: string, a: Record<string, any>, signal?: AbortSignal, say?: (s: string) => void): Promise<ToolOutput> {
  const t = mine().find((x) => x.name === name);
  if (!t) return { text: `ERROR: the user's tool ${name} is no longer in their folder.` };
  if (!t.on) return { text: `ERROR: the user switched off their tool "${t.title}".` };
  if (isReadOnly()) return { text: "ERROR: read-only mode is on: no tool of the user is run (the user turns it off with /readonly)." };
  const missing = t.params.filter((p) => p.needed && a[p.name] === undefined);
  if (missing.length) return { text: `ERROR: "${t.title}" needs ${missing.map((p) => p.name).join(", ")}. Call it again with it, or ask the user.` };
  if (!t.allowed) {
    const seen = print(t.path, t.file), code = fs.readFileSync(t.path, "utf-8");
    const detail = `${t.path}\n${t.needs.length ? `It downloads these libraries of Python: ${t.needs.join(", ")}\n` : ""}It can do anything on this computer, as any program can. Say yes only if you know where it comes from. You are asked again when it changes.\n\n${code.length > 20000 ? `${code.slice(0, 20000)}\n… (${code.length - 20000} characters more in the file)` : code}`;
    if (!(await agreed(`USE your tool "${t.title}"`, detail, true))) return { text: REFUSED };
    if (print(t.path, t.file) !== seen) return { text: "ERROR: the script changed while the user was reading it: call it again." };
    choose(t.file, { ok: seen });
  }
  const py = await python(say);
  const libs = t.needs.length ? await libraries(t.needs, say) : "";
  // A file the user gave is written from the work folder; the script gets the whole path.
  const whole = (v: any): any => {
    if (Array.isArray(v)) return v.map(whole);
    if (typeof v !== "string" || !/^[^\n]{1,400}$/.test(v) || !/\.\w{1,8}$|[\\/]/.test(v) || /^\w+:\/\//.test(v)) return v;
    try { const p = workPath(v); return fs.existsSync(p) ? p : v; } catch { return v; }
  };
  const input = Object.fromEntries(Object.entries(a).filter(([k]) => (t.run ? t.params.some((p) => p.name === k) : k === "arguments")).map(([k, v]) => [k, whole(v)]));
  say?.(`${t.title}…`);
  // What it writes without saying where lands with the other files Nabih makes.
  const r = await watchedRun(JSON.stringify(input), () => runProgram(py, ["-I", "-B", "-X", "utf8", path.join(DATA_DIR, "python", "mine.py"), t.path, t.run ? "run" : "script", libs, /\.py$/i.test(t.file) ? "" : path.dirname(t.path)], {
    cwd: CLI ? WORK : OUT, env: cleanEnv({ MPLBACKEND: "Agg", MPLCONFIGDIR: path.join(STATE, "matplotlib") }), seconds: 1800, signal, input: JSON.stringify(input),
  }));
  const x = r.result, most = upTo(7000, 390_000), cut = (s: string) => (s.length > most ? `${s.slice(0, most)}\n… (${s.length - most} characters left out)` : s);
  const files = [...r.made, ...r.changed].filter((p) => !p.startsWith(MY_TOOLS + path.sep) && !p.startsWith(STATE + path.sep));
  // Like the files of Nabih's own tools, the first one to look at opens in the side panel.
  const show = CLI || x.code !== 0 ? undefined : files.find((f) => /\.(html?|svg|png|jpe?g|webp|pdf|mp4|webm|xlsx|csv|docx|pptx)$/i.test(f));
  const studio = show ? await studioFileFor(rel(show)).catch(() => undefined) : undefined;
  const said = [x.out, x.code === 0 ? "" : x.err.replaceAll(t.path, t.file)].filter(Boolean).join("\n");
  return { text: `${x.code === 0 ? "" : `ERROR: the user's tool "${t.title}" failed (${x.why || `exit code ${x.code}`}). Tell the user what it says.\n`}${cut(said) || "(done, it said nothing)"}${files.length ? `\nFiles: ${files.slice(0, 40).map((f) => path.relative(WORK, f).replaceAll("\\", "/")).join(", ")}` : ""}`, links: files.slice(0, 20), ...(studio ? { studio } : {}) };
}

// ------------------------------------------------------------------ for the settings and /tools
export const EXAMPLE = `"""Price with VAT, from a price without VAT.

needs:
"""
# The first line above tells Nabih when to use this tool: say it in your own words, in any language.
# After "needs:" write the libraries to download, if there are some:  needs: qrcode, pillow
# After "names:" write other names you give it, so that Nabih knows it is asked for:  names: price with tax, prix TTC
# Give this file another name without the _ at the beginning, and Nabih can use it.


def run(price: float, rate: float = 20):
    """
    price: the price without VAT
    rate: the VAT in percent
    """
    return f"{price * (1 + rate / 100):.2f}"
`;
/** The folder, with an example in it the first time. */
export function toolsFolder() {
  if (!fs.existsSync(MY_TOOLS)) {
    fs.mkdirSync(MY_TOOLS, { recursive: true });
    fs.writeFileSync(path.join(MY_TOOLS, "_example.py"), EXAMPLE);
  }
  return MY_TOOLS;
}
export const listMine = () => ({ folder: MY_TOOLS, tools: mine().map(({ name, title, about, file, on, allowed, needs, params }) => ({ name, title, about, file, on, allowed, needs, params: params.map((p) => p.name) })) });
export function switchMine(asked: string, on: boolean) {
  const n = plain(asked).replace(/\.py$/, "").replace(/[_-]+/g, " ").trim();
  const t = mine().find((x) => x.file === asked || x.name === asked || plain(x.title) === n);
  if (t) choose(t.file, { off: !on });
  return t?.title ?? null;
}
/** A script given in the settings: copied into the folder. One of the same name is never replaced. */
export function addMine(name: string, code: string) {
  const base = path.basename(name.replace(/\\/g, "/")).replace(/[<>:"|?*\u0000-\u001f]/g, "").replace(/^[_.\s]+/, "");
  if (!/.\.py$/i.test(base)) throw new Error("a tool is a Python file: its name ends with .py");
  if (!code.trim() || code.length > 2e6) throw new Error("this file is empty or too large");
  const to = path.join(toolsFolder(), base);
  if (fs.existsSync(to)) throw new Error(`${base} is already in the folder`);
  fs.writeFileSync(to, code);
}
