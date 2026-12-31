/**
 * Archives: zip, 7z, rar, tar, gz, xz, bz2, iso, cab… are opened by 7-Zip (7z-wasm: GNU LGPL + unRAR restriction), inside Nabih.
 * Its code for RAR may not be used to develop a RAR (WinRAR) compatible archiver: a .rar is made only by the WinRAR of the user.
 * Everything is unpacked in an empty folder of ours first, then put in its place: nothing can be written elsewhere.
 */
import fs from "fs";
import { createRequire } from "module";
import path from "path";
import { Worker } from "worker_threads";
import { CLI, OUT, STATE, WORK, dropDir, rel, safeName, workPath } from "./config.ts";
import { moveTo } from "./ffmpegTool.ts";
import type { ToolOutput } from "./files.ts";
import { chosen, human, madeFile, told } from "./folder.ts";
import { cleanEnv, runProgram } from "./toolkit.ts";

type Opts = { onStatus?: (s: string) => void; signal?: AbortSignal };
const EXT = /\.(zip|7z|rar|r\d\d|tar|t?gz|t?xz|t?bz2|tbz|zst|iso|cab|arj|lzh|z|001)$/i;

const WORKER = `const { workerData: d, parentPort } = require("worker_threads");
(async () => {
  const m = { exports: {} }, out = [];
  new Function("module", "exports", "require", "__dirname", "__filename", d.code)(m, m.exports, require, d.dir, d.dir);
  let status = 0;
  const z = await (m.exports.default ?? m.exports)({ wasmBinary: d.wasm, print: (s) => out.push(s), printErr: (s) => out.push(s), stdin: () => null, quit: (c) => { status = c; } });
  for (const [at, real] of Object.entries(d.mounts)) z.FS.mkdir(at), z.FS.mount(z.NODEFS, { root: real }, at);
  if (d.list) z.FS.writeFile("/list.txt", d.list);
  if (d.cwd) z.FS.chdir(d.cwd);
  try { const r = z.callMain(d.args); if (typeof r === "number" && r) status = r; } catch (e) { if (typeof e?.status === "number") status = e.status; else { status = status || 2; out.push("ERROR: stopped inside: " + (e?.message ?? e)); } }
  parentPort.postMessage({ status, out: out.join("\\n") });
})().catch((e) => parentPort.postMessage({ status: 2, out: "ERROR: " + (e?.message ?? e) }));`;

/** Runs 7-Zip beside Nabih, so that the window goes on. */
function seven(args: string[], o: { mounts: Record<string, string>; cwd?: string; list?: string[]; signal?: AbortSignal }): Promise<{ status: number; out: string }> {
  const file = createRequire(import.meta.url).resolve("7z-wasm"), dir = path.dirname(file);
  return new Promise((ok, no) => {
    const w = new Worker(WORKER, { eval: true, workerData: { args, mounts: o.mounts, cwd: o.cwd, list: o.list?.join("\n"), dir, code: fs.readFileSync(file, "utf-8"), wasm: fs.readFileSync(path.join(dir, "7zz.wasm")) }, stdout: true, stderr: true });
    const stop = () => void w.terminate();
    o.signal?.addEventListener("abort", stop, { once: true });
    const end = () => o.signal?.removeEventListener("abort", stop);
    w.once("message", (r) => (end(), ok(r), void w.terminate()));
    w.once("error", (e) => (end(), no(e)));
    w.once("exit", () => (end(), no(new Error("stopped"))));
  });
}

interface Entry { name: string; size: number; dir: boolean; locked: boolean; link: boolean }
function entriesOf(out: string): Entry[] {
  const body = out.split(/^-{10}\s*$/m).slice(1).join("\n");
  return body.split(/\n\s*\n/).map((b) => {
    const f = (k: string) => new RegExp(`^${k} = (.*)$`, "m").exec(b)?.[1] ?? "";
    return { name: f("Path"), size: Number(f("Size")) || 0, dir: f("Folder") === "+" || /^D/.test(f("Attributes")), locked: f("Encrypted") === "+", link: Boolean(f("Symbolic Link") || f("Hard Link")) };
  }).filter((e) => e.name);
}
const LOCKED = /wrong password|enter password|encrypted archive|encrypted file/i;
const needsWord = (given: boolean, name: string) => ({ text: given ? `ERROR: this password does not open ${name}. Ask the user for the right one.` : `ERROR: ${name} is protected by a password. Ask the user for it, then call again with password.` });
/** What 7-Zip says when it fails, without its long header. */
const why = (out: string) => out.split("\n").map((l) => l.trim()).filter((l) => /error|cannot|can't|unexpected|unsupported|missing/i.test(l) && !/^(sub items )?errors?: \d+$/i.test(l)).slice(-3).join("; ").slice(0, 300) || "the archive is damaged or of an unknown kind";
/** The first part of an archive cut in several files. */
function firstPart(p: string) {
  const dir = path.dirname(p), n = path.basename(p);
  const want = n.replace(/\.part(\d+)\.rar$/i, (_m, d: string) => `.part${"1".padStart(d.length, "0")}.rar`).replace(/\.r\d\d$/i, ".rar").replace(/\.(\d{3})$/, ".001");
  return fs.existsSync(path.join(dir, want)) ? path.join(dir, want) : p;
}
const space = (dir: string) => { try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch { return Infinity; } };
function freeName(p: string) {
  const { dir, name, ext } = path.parse(p);
  let q = p;
  for (let i = 2; fs.existsSync(q); i++) q = path.join(dir, `${name} (${i})${ext}`);
  return q;
}
/** A place for the results: the one asked, or resultats/ in the window. */
const place = (given: unknown, name: string) => (given ? workPath(CLI || /[\\/]/.test(String(given)) ? String(given) : `resultats/${given}`) : path.join(CLI ? WORK : OUT, name));
const work = () => { fs.mkdirSync(STATE, { recursive: true }); return fs.mkdtempSync(path.join(STATE, "archive-")); };
const inside = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? inside(path.join(dir, e.name)) : e.isFile() ? [path.join(dir, e.name)] : []));
const bare = (n: string) => n.replace(/\.part\d+\.rar$/i, "").replace(/\.tar\.\w+$/i, "").replace(/\.\d{3}$/, "").replace(EXT, "");

/** The program of WinRAR that works without a window, when the user has it. */
export function winrar(): string | null {
  if (process.env.NABIH_RAR) return process.env.NABIH_RAR;
  if (process.platform !== "win32") return null;
  return [process.env.ProgramW6432, process.env.ProgramFiles, process.env["ProgramFiles(x86)"]].filter(Boolean).map((d) => path.join(d!, "WinRAR", "Rar.exe")).find((p) => fs.existsSync(p)) ?? null;
}

export async function archive(a: Record<string, any>, o: Opts = {}): Promise<ToolOutput> {
  const name = String(a.zip ?? a.archive ?? "").trim(), word = a.password ? String(a.password) : "";
  let action = String(a.action ?? "").toLowerCase();
  if (!/^(create|extract|list)$/.test(action)) action = name && fs.existsSync(workPath(name)) ? "extract" : "create";
  return action === "create" ? make(a, name, word, o) : open(action, a, name || String(a.path ?? (Array.isArray(a.paths) ? a.paths[0] : a.paths) ?? ""), word, o);
}

async function open(action: string, a: Record<string, any>, given: string, word: string, o: Opts): Promise<ToolOutput> {
  let src = workPath(given);
  if (!given || !fs.existsSync(src) || fs.statSync(src).isDirectory()) return { text: `ERROR: archive not found: ${given || "(give zip: the archive)"}. find_files gives the exact name.` };
  src = firstPart(src);
  const file = path.basename(src), mounts = { "/src": path.dirname(src) };
  const seen = await seven(["l", "-slt", "-scsUTF-8", `-p${word}`, "--", `/src/${file}`], { mounts, signal: o.signal });
  const all = entriesOf(seen.out);
  // A 7z whose names are hidden too: 7-Zip stops there without a word.
  const mute = /\.(7z|001)$/i.test(file) && /^ERROR: stopped inside/m.test(seen.out);
  if (!all.length) return LOCKED.test(seen.out) || mute ? needsWord(Boolean(word), rel(src)) : seen.status ? { text: `ERROR: ${rel(src)} could not be opened: ${why(seen.out)}` } : { text: `${rel(src)} is empty.` };
  const files = all.filter((e) => !e.dir), total = files.reduce((n, e) => n + e.size, 0);
  if (action === "list") return { text: `${rel(src)}: ${files.length} files, ${human(total)} once unpacked${files.some((e) => e.locked) ? ", protected by a password" : ""}\n${told(files.map((e) => `${e.name} (${human(e.size)})`), 100)}` };
  if (all.some((e) => /(^|[\\/])\.\.([\\/]|$)|^([\\/]|[a-z]:)/i.test(e.name))) return { text: `ERROR: ${rel(src)} was not opened: it holds names that would write outside its folder (${all.find((e) => /\.\.|^[\\/]|:/.test(e.name))?.name}). Such an archive is dangerous.` };
  if (files.some((e) => e.locked) && !word) return needsWord(false, rel(src));
  // Twice: it is unpacked beside, and a disk that is full stops the computer.
  if (total > space(WORK) * 0.9) return { text: `ERROR: ${rel(src)} opens to ${human(total)} and there is not enough room on the disk.` };
  o.onStatus?.(`Opening ${file}: ${files.length} files, ${human(total)}…`);
  const only = (Array.isArray(a.paths) ? a.paths : a.paths ? [a.paths] : []).map(String).filter((p: string) => name(p) !== file);
  const wanted = a.pattern ? [String(a.pattern)] : a.zip ? only : [];
  const tmp = work();
  try {
    let r = await seven(["x", "-y", "-o/out", `-p${word}`, "-scsUTF-8", "-r", "--", `/src/${file}`, ...wanted], { mounts: { ...mounts, "/out": tmp }, signal: o.signal });
    let got = inside(tmp);
    // .tar.gz: the tar is inside.
    if (got.length === 1 && /\.tar$/i.test(got[0]) && !/\.tar$/i.test(file)) {
      const tar = path.basename(got[0]), two = work();
      try {
        const names = entriesOf((await seven(["l", "-slt", "-scsUTF-8", "--", `/in/${tar}`], { mounts: { "/in": tmp }, signal: o.signal })).out);
        if (names.some((e) => /(^|[\\/])\.\.([\\/]|$)|^[\\/]/.test(e.name))) return { text: `ERROR: ${rel(src)} was not opened: it holds names that would write outside its folder.` };
        r = await seven(["x", "-y", "-o/out", "-scsUTF-8", "--", `/in/${tar}`], { mounts: { "/in": tmp, "/out": two }, signal: o.signal });
        fs.rmSync(got[0], { force: true });
        for (const p of inside(two)) { const to = path.join(tmp, path.relative(two, p)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(p, to); }
        got = inside(tmp);
      } finally { dropDir(two); }
    }
    if (r.status > 1 && LOCKED.test(r.out)) return needsWord(Boolean(word), rel(src));
    if (!got.length) return { text: r.status > 1 ? `ERROR: ${rel(src)}: ${why(r.out)}` : `ERROR: nothing in ${rel(src)} matches ${wanted.join(", ")}. action = list shows what it holds.` };
    const dest = a.to ? workPath(String(a.to)) : freeName(place("", bare(file))), made: string[] = [];
    for (const p of got) {
      const to = freeName(path.join(dest, path.relative(tmp, p)));
      fs.mkdirSync(path.dirname(to), { recursive: true });
      madeFile(to);
      moveTo(p, to);
      made.push(to);
    }
    const risky = made.filter((p) => /\.(exe|msi|scr|bat|cmd|ps1|vbs|js|jar|lnk|com|hta)$/i.test(p)).length, links = all.filter((e) => e.link).length;
    return {
      text: `${made.length} file(s) unpacked in ${rel(dest)}/ (${human(made.reduce((n, p) => n + fs.statSync(p).size, 0))}):\n${told(made.map(rel), 40)}${r.status > 1 ? `\nWARNING: not everything could be read: ${why(r.out)}. Tell the user.` : ""}${links ? `\n${links} link(s) were left out.` : ""}${risky ? `\n${risky} of them are programs or scripts: tell the user to open them only if they know who made them.` : ""}`,
      links: made.slice(0, 20),
    };
  } finally { dropDir(tmp); }
}
const name = (p: string) => path.basename(p.replace(/\\/g, "/"));

async function make(a: Record<string, any>, given: string, word: string, o: Opts): Promise<ToolOutput> {
  const said = String(a.format ?? "").toLowerCase().replace(/^\./, "").replace(/^tgz$/, "tar.gz"), own = /\.(tar\.gz|tgz|zip|7z|rar|tar)$/i.exec(given)?.[1].toLowerCase().replace("tgz", "tar.gz");
  const kind = said || own || "zip";
  if (!/^(zip|7z|rar|tar|tar\.gz)$/.test(kind)) return { text: "ERROR: format must be zip, 7z, rar, tar or tar.gz." };
  const named = (Array.isArray(a.paths) ? a.paths : a.paths ? [a.paths] : a.path ? [a.path] : []).map(String);
  if (!CLI && !named.length && !a.pattern) return { text: "ERROR: give paths: the files or folders to put in the archive (list_files shows them)." };
  const stem = safeName(name(given).replace(/\.(tar\.gz|tgz|zip|7z|rar|tar)$/i, "") || (named.length === 1 && !/[*?]/.test(named[0]) ? path.parse(name(named[0])).name : "archive"));
  const dir = /[\\/]/.test(given) ? path.dirname(workPath(given)) : CLI ? WORK : OUT, final = freeName(path.join(dir, `${stem}.${kind}`));
  const files = chosen(named.length || a.pattern ? a : { pattern: "*" }, true).filter((p) => !p.startsWith(STATE + path.sep) && !/^\.nabih-(keys|phone)/i.test(path.basename(p)));
  if (!files.length) return { text: "ERROR: no file to put in the archive." };
  // The names inside start where the files have their last folder in common.
  const tops = named.length && !named.some((n) => /[*?]/.test(n)) ? named.map((n) => path.dirname(workPath(n))) : files.map((p) => path.dirname(p));
  let base = tops[0];
  while (!tops.every((t) => t === base || t.startsWith(base.endsWith(path.sep) ? base : base + path.sep))) base = path.dirname(base);
  if (path.relative(WORK, base).startsWith("..")) base = WORK;
  const list = files.map((p) => path.relative(base, p)), before = files.reduce((n, p) => n + fs.statSync(p).size, 0);
  if (before > space(WORK) * 0.9) return { text: `ERROR: the files take ${human(before)} and there is not enough room on the disk for the archive.` };
  if (word && /^tar/.test(kind)) return { text: "ERROR: a tar archive has no password. Use zip or 7z." };
  if (word && kind === "zip" && /[^\x20-\x7e]/.test(word)) return { text: "ERROR: the password of a zip must be in Latin letters and figures. With this password use format 7z (it takes Arabic), or ask the user for another one." };
  const part = Math.max(0, Number(a.split_mb) || 0);
  o.onStatus?.(`Making ${path.basename(final)}: ${files.length} files, ${human(before)}…`);
  const tmp = work(), target = path.basename(final);
  try {
    if (kind === "rar") {
      const rar = winrar();
      if (!rar) return { text: "ERROR: a .rar can only be made by WinRAR, and WinRAR is not installed on this computer (Nabih opens .rar files without it). Call again with format zip: WinRAR and Windows open it. Tell the user why it is a zip." };
      const names = path.join(tmp, "list.txt");
      fs.writeFileSync(names, "\ufeff" + list.join("\r\n"), "utf16le");
      const r = await runProgram(rar, ["a", "-idq", "-y", "-r-", "-m5", "-scul", ...(word ? [`-hp${word}`] : []), ...(part ? [`-v${Math.round(part * 1000)}k`] : []), path.join(tmp, target), `@${names}`], { cwd: base, env: cleanEnv(), signal: o.signal, seconds: 3600 });
      fs.rmSync(names, { force: true });
      if (!inside(tmp).length) return { text: `ERROR: WinRAR did not make the archive: ${(r.why || r.err || r.out).slice(-300)}` };
    } else {
      const mounts = { "/in": base, "/out": tmp }, posix = list.map((p) => p.split(path.sep).join("/")), first = kind === "tar.gz" ? `${stem}.tar` : target;
      const how = kind === "zip" ? ["-tzip", "-mcu=on", ...(word ? ["-mem=AES256"] : [])] : kind === "7z" ? ["-t7z", "-mmt=1", ...(word ? ["-mhe=on"] : [])] : ["-ttar"];
      let r = await seven(["a", ...how, ...(kind === "tar.gz" || kind === "tar" ? [] : [`-mx=${a.level === "strong" ? 9 : 5}`]), ...(word ? [`-p${word}`] : []), ...(part && kind !== "tar.gz" ? [`-v${Math.round(part * 1e6)}b`] : []), "-spd", "-scsUTF-8", `/out/${first}`, "@/list.txt"], { mounts, cwd: "/in", list: posix, signal: o.signal });
      if (kind === "tar.gz" && r.status < 2) {
        r = await seven(["a", "-tgzip", "-mx=5", ...(part ? [`-v${Math.round(part * 1e6)}b`] : []), "--", `/out/${target}`, `/out/${first}`], { mounts, signal: o.signal });
        fs.rmSync(path.join(tmp, first), { force: true });
      }
      if (r.status) return { text: `ERROR: the archive was not made: ${why(r.out)}` };
    }
    fs.mkdirSync(dir, { recursive: true });
    const made = inside(tmp).sort().map((p) => {
      const to = freeName(path.join(dir, path.basename(p)));
      madeFile(to);
      moveTo(p, to);
      return to;
    });
    const after = made.reduce((n, p) => n + fs.statSync(p).size, 0);
    return { text: `${made.map(rel).join(", ")}: ${files.length} files, ${human(before)} → ${human(after)}${word ? ", protected by the password" : ""}${before > 300_000 && after > before * 0.93 ? "\n(PDF, pictures, videos and Office files are already compressed: an archive hardly makes them smaller. compress_files does.)" : ""}`, links: made };
  } finally { dropDir(tmp); }
}
