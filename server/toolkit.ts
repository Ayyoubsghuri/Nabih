/**
 * What Nabih needs to drive other programs, installed once in its own folder when it is first used, after the user's yes:
 * its own Python (with the libraries of data/python/requirements.txt), and its own Node.js when the computer has none.
 * Nothing of the Python or Node.js of the computer is used or changed.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DATA_DIR, STATE } from "./config.ts";
import { UV } from "./docling.ts";
import { fetchFiles, type Wanted } from "./downloads.ts";
import { agreed } from "./folder.ts";
import { withoutKeys } from "./keys.ts";

export const WIN = process.platform === "win32";
export const HOME = process.env.NABIH_APPS_DIR || (WIN && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Nabih", "apps") : path.join(STATE, "apps"));
/** Changes when what is installed changes. */
const VERSION = "1";
const READY = path.join(HOME, "python.json");
const ENV = path.join(HOME, "env");
const PY = path.join(ENV, ...(WIN ? ["Scripts", "python.exe"] : ["bin", "python"]));
const TOOLS = path.join(HOME, "tools");
const UV_EXE = path.join(TOOLS, WIN ? "uv.exe" : "uv");
const NODE_VERSION = "v24.24.0";
const NODE: Record<string, Wanted> = {
  "win32-x64": { url: `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-win-x64.zip`, name: "node.zip", size: 37858374, sha256: "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc" },
  "linux-x64": { url: `https://nodejs.org/dist/${NODE_VERSION}/node-${NODE_VERSION}-linux-x64.tar.gz`, name: "node.tar.gz", size: 58536341, sha256: "dde10a3a9dc4b3a942ecd0aef322dd9ed3ad869eebe7988cfba8101efd6ea937" },
};
type Status = ((s: string) => void) | undefined;
/** Says a percentage only when it changes. */
const percent = (say: Status, what: string) => {
  let last = -1;
  return (p: number) => p !== last && say?.(`${what}: ${(last = p)}%`);
};

/** The environment of the programs Nabih starts: without the keys of the user, and without what is Nabih's own. */
export function cleanEnv(more: Record<string, string> = {}): Record<string, string> {
  const e: Record<string, string> = {};
  for (const [k, v] of Object.entries(withoutKeys())) if (v !== undefined && !/^(NABIH_|ELECTRON_|NODE_ENV$|PORT$|PYTHON|VIRTUAL_ENV|CONDA|UV_|PIP_)/i.test(k)) e[k] = v;
  return { ...e, ...more };
}
/** For programs that are not Nabih's (npx, uvx): only what a program needs to run. The other variables of the user may hold secrets. */
export function smallEnv(more: Record<string, string> = {}): Record<string, string> {
  const need = /^(PATH|PATHEXT|HOME|USER|USERNAME|LOGNAME|SHELL|TERM|LANG|LC_\w+|TMP|TEMP|TMPDIR|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|PROGRAMW6432|USERPROFILE|HOMEDRIVE|HOMEPATH|PROCESSOR_ARCHITECTURE|NUMBER_OF_PROCESSORS|OS|DISPLAY|WAYLAND_DISPLAY|XDG_\w+|DBUS_SESSION_BUS_ADDRESS|(HTTPS?|ALL|NO)_PROXY|SSL_CERT_(FILE|DIR)|NODE_EXTRA_CA_CERTS|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE)$/i;
  return { ...Object.fromEntries(Object.entries(cleanEnv()).filter(([k]) => need.test(k))), ...more };
}

export interface Ran { code: number | null; out: string; err: string; why: string }
/** Starts a program without a window and waits for it. No shell: what is in the arguments is never a command. */
export function runProgram(exe: string, args: string[], o: { cwd: string; env: Record<string, string>; seconds: number; signal?: AbortSignal; input?: string; onText?: (t: string) => void }): Promise<Ran> {
  return new Promise((done) => {
    const p = spawn(exe, args, { cwd: o.cwd, env: o.env, windowsHide: true, detached: !WIN, stdio: [o.input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    const got = { out: [] as Buffer[], err: [] as Buffer[] };
    let size = 0, why = "";
    const stop = (reason: string) => {
      why ||= reason;
      endTree(p.pid);
    };
    const timer = setTimeout(() => stop(`stopped after ${o.seconds} s`), o.seconds * 1000);
    const onAbort = () => stop("stopped by the user");
    const onExit = () => endTree(p.pid);
    o.signal?.addEventListener("abort", onAbort, { once: true });
    process.once("exit", onExit);
    const take = (to: Buffer[]) => (b: Buffer) => {
      to.push(b);
      o.onText?.(b.toString("utf-8"));
      if ((size += b.length) > 2e7) stop("too much output");
    };
    p.stdout!.on("data", take(got.out));
    p.stderr!.on("data", take(got.err));
    if (o.input !== undefined) p.stdin!.on("error", () => {}).end(o.input);
    let over = false;
    const end = (code: number | null, e?: Error) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      o.signal?.removeEventListener("abort", onAbort);
      process.removeListener("exit", onExit);
      const text = (b: Buffer[]) => Buffer.concat(b).toString("utf-8").replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r\n/g, "\n").trim();
      done({ code, out: text(got.out), err: text(got.err), why: e?.message ?? why });
    };
    p.on("error", (e) => end(null, e));
    p.on("close", (code) => end(code));
    // A program that stays open in the background (a viewer) can hold the output: what it said is enough.
    p.on("exit", (code) => setTimeout(() => end(code), 1500));
  });
}
/** Stops a program and those it started. */
export function endTree(pid?: number) {
  if (!pid) return;
  if (WIN) spawn("taskkill", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, stdio: "ignore" }).on("error", () => {});
  else try { process.kill(-pid, "SIGKILL"); } catch { try { process.kill(pid, "SIGKILL"); } catch { /* already stopped */ } }
}

// ------------------------------------------------------------------ Python
const uvEnv = () => cleanEnv({ UV_PYTHON_INSTALL_DIR: path.join(HOME, "python"), UV_CACHE_DIR: path.join(HOME, "cache"), UV_TOOL_DIR: path.join(HOME, "uvtools"), UV_NO_CONFIG: "1", UV_PYTHON_PREFERENCE: "only-managed", UV_NO_PROGRESS: "1", UV_HTTP_TIMEOUT: "120", UV_PYTHON_INSTALL_REGISTRY: "0", UV_PYTHON_INSTALL_BIN: "0" });
const supported = () => Boolean(UV[`${process.platform}-${process.arch}`]);
export const pythonReady = () => {
  try {
    return JSON.parse(fs.readFileSync(READY, "utf-8")).version === VERSION && fs.existsSync(PY);
  } catch {
    return false;
  }
};
/** An archive (a wheel is a zip too) into this folder; the archive goes away. */
export async function unzip(file: string, dir: string) {
  if (WIN) return unpack(file, dir, false);
  const r = await runProgram("unzip", ["-qo", file, "-d", dir], { cwd: dir, env: cleanEnv(), seconds: 300 });
  if (r.code !== 0) throw new Error(`could not unpack ${path.basename(file)}: ${r.err.slice(-300) || r.why}`);
  fs.rmSync(file, { force: true });
}
export async function unpack(file: string, dir: string, strip: boolean) {
  // The tar of Windows cannot open a path with Arabic letters: it works from the folder, with short names.
  const tar = WIN ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
  const r = await runProgram(tar, ["-xf", path.relative(dir, file), ...(strip ? ["--strip-components=1"] : [])], { cwd: dir, env: cleanEnv(), seconds: 300 });
  if (r.code !== 0) throw new Error(`could not unpack ${path.basename(file)}: ${r.err.slice(-300) || r.why}`);
  fs.rmSync(file, { force: true });
}
async function uv(say: Status) {
  if (fs.existsSync(UV_EXE)) return;
  const pack = UV[`${process.platform}-${process.arch}`];
  await fetchFiles([pack], TOOLS, "Python", percent(say, "Python for Nabih, step 1 of 2"));
  await unpack(path.join(TOOLS, pack.name), TOOLS, !WIN);
}
let installing: Promise<void> | null = null;
async function installPython(say: Status) {
  const free = (fs.mkdirSync(HOME, { recursive: true }), fs.statfsSync(HOME));
  if (free.bavail * free.bsize < 1.5e9) throw new Error("Python for Nabih needs 1.5 GB of free disk space");
  await uv(say);
  const step = async (args: string[]) => {
    const r = await runProgram(UV_EXE, args, { cwd: HOME, env: uvEnv(), seconds: 1800 });
    if (r.code !== 0) throw new Error(`Python for Nabih could not be installed: ${(r.err || r.why).split("\n").slice(-4).join(" ").slice(0, 500)}`);
  };
  say?.("Python for Nabih, step 2 of 2: Python and its libraries (about 150 MB)…");
  await step(["venv", "--python", "3.12", "--allow-existing", ENV]);
  await step(["pip", "install", "--python", PY, "--require-hashes", "--only-binary", ":all:", "-r", path.join(DATA_DIR, "python", "requirements.txt")]);
  fs.writeFileSync(READY, JSON.stringify({ version: VERSION }));
  fs.rmSync(path.join(HOME, "cache"), { recursive: true, force: true });
}
/** Other libraries, for a tool of the user: in a folder of their own, ready-made packages only (none runs code to install itself). */
export async function libraries(names: string[], say: Status): Promise<string> {
  const wrong = names.filter((n) => !/^[A-Za-z0-9][\w.-]*(\[[\w,-]+\])?([=<>!~]=?[\w.*,<>=!~]+)?$/.test(n));
  if (wrong.length) throw new Error(`these are not names of libraries: ${wrong.join(", ")}`);
  const there = new Set([...fs.readFileSync(path.join(DATA_DIR, "python", "requirements.txt"), "utf-8").matchAll(/^([\w.-]+)==/gm)].map((m) => m[1].toLowerCase().replace(/[-_.]+/g, "-")));
  const list = names.filter((n) => !there.has(n.toLowerCase().replace(/[-_.]+/g, "-"))).sort();
  if (!list.length) return "";
  const dir = path.join(HOME, "libraries", crypto.createHash("sha256").update(list.join("\n")).digest("hex").slice(0, 16)), done = path.join(dir, ".ready");
  if (fs.existsSync(done)) return dir;
  say?.(`downloading ${list.join(", ")}…`);
  await uv(say);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const r = await runProgram(UV_EXE, ["pip", "install", "--python", PY, "--target", dir, "--only-binary", ":all:", ...list], { cwd: HOME, env: uvEnv(), seconds: 1800 });
  if (r.code !== 0) throw new Error(`the libraries ${list.join(", ")} could not be installed: ${(r.err || r.why).split("\n").slice(-4).join(" ").slice(0, 500)}`);
  fs.writeFileSync(done, "");
  return dir;
}
/** The Python of Nabih; installed the first time, after a yes. An error is what to tell the model. */
export async function python(say: Status): Promise<string> {
  if (pythonReady()) return PY;
  if (!supported()) throw new Error("the Python of Nabih is not available for this computer");
  if (!installing && !(await agreed("INSTALL Python for Nabih, one time (about 150 MB to download, 500 MB on the disk)", `It drives the other programs and runs Python code.\nIn Nabih's own folder: ${HOME}`))) throw new Error("not done: the user does not want to install the Python of Nabih. Do it another way, or ask what they want instead.");
  installing ??= installPython(say).finally(() => (installing = null));
  await installing;
  return PY;
}

const others = new Map<string, Promise<string>>();
/** Another Python of Nabih, with the libraries of one list: they do not mix with those of run_python. may: asks the user. */
export function ownPython(name: string, list: string, room: number, say: Status, may: () => Promise<boolean>): Promise<string> {
  const dir = path.join(HOME, name), ready = path.join(dir, "ready.txt"), exe = path.join(dir, ...(WIN ? ["Scripts", "python.exe"] : ["bin", "python"]));
  const wanted = crypto.createHash("sha1").update(fs.readFileSync(list)).digest("hex");
  if (fs.existsSync(exe) && fs.existsSync(ready) && fs.readFileSync(ready, "utf-8") === wanted) return Promise.resolve(exe);
  let work = others.get(name);
  if (!work) others.set(name, (work = (async () => {
    if (!supported()) throw new Error("the Python of Nabih is not available for this computer");
    if (!(await may())) throw new Error("not done: the user does not want to install it");
    fs.mkdirSync(HOME, { recursive: true });
    const free = fs.statfsSync(HOME);
    if (free.bavail * free.bsize < room) throw new Error(`it needs ${(room / 1e9).toFixed(1)} GB of free disk space`);
    await uv(say);
    say?.("installing (first time only, a few minutes)…");
    for (const args of [["venv", "--python", "3.12", "--allow-existing", dir], ["pip", "install", "--python", exe, "--require-hashes", "--only-binary", ":all:", "-r", list]]) {
      const r = await runProgram(UV_EXE, args, { cwd: HOME, env: uvEnv(), seconds: 1800 });
      if (r.code !== 0) throw new Error(`it could not be installed: ${(r.err || r.why).split("\n").slice(-4).join(" ").slice(0, 500)}`);
    }
    fs.writeFileSync(ready, wanted);
    fs.rmSync(path.join(HOME, "cache"), { recursive: true, force: true });
    return exe;
  })().finally(() => others.delete(name))));
  return work;
}

// ------------------------------------------------------------------ npx and uvx, for the MCP servers
const nodeDir = path.join(HOME, `node-${NODE_VERSION}`);
const nodeAt = (dir: string) => {
  const exe = path.join(dir, WIN ? "node.exe" : "node");
  const npx = [path.join(dir, "node_modules", "npm", "bin", "npx-cli.js"), path.join(dir, "..", "lib", "node_modules", "npm", "bin", "npx-cli.js")].find((p) => fs.existsSync(p));
  return npx && fs.existsSync(exe) ? { exe, npx, dir } : null;
};
const ownNode = () => nodeAt(WIN ? nodeDir : path.join(nodeDir, "bin"));
/** Node.js of the computer, else the one of Nabih (after a yes). */
async function node(say: Status) {
  const real = (d: string) => { try { return path.dirname(fs.realpathSync(path.join(d, WIN ? "node.exe" : "node"))); } catch { return d; } };
  const there = (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter).filter(Boolean).map((d) => nodeAt(d) ?? nodeAt(real(d))).find(Boolean) ?? ownNode();
  if (there) return there;
  const pack = NODE[`${process.platform}-${process.arch}`];
  if (!pack) throw new Error("Node.js is needed: the user can install it from https://nodejs.org");
  if (!(await agreed("INSTALL Node.js for Nabih, one time (about 40 MB to download)", `It runs this service.\nIn Nabih's own folder: ${HOME}`))) throw new Error("not done: the user does not want to install Node.js. Ask what they want instead.");
  await fetchFiles([pack], TOOLS, "Node.js", percent(say, "Node.js for Nabih"));
  const next = `${nodeDir}.new`;
  fs.rmSync(next, { recursive: true, force: true });
  fs.mkdirSync(next, { recursive: true });
  await unpack(path.join(TOOLS, pack.name), next, true);
  fs.renameSync(next, nodeDir);
  const own = ownNode();
  if (!own) throw new Error("Node.js for Nabih is not complete: try again");
  return own;
}
/** The program and arguments that really start "npx …" or "uvx …"; another command is started as it is. */
export async function starter(command: string, args: string[], say: Status): Promise<{ command: string; args: string[]; env: Record<string, string> }> {
  const name = path.basename(command).replace(/\.(exe|cmd)$/i, "").toLowerCase();
  if (name === "npx" || name === "node") {
    const n = await node(say);
    return { command: n.exe, args: name === "npx" ? [n.npx, ...args] : args, env: { PATH: `${n.dir}${path.delimiter}${process.env.PATH ?? process.env.Path ?? ""}` } };
  }
  if (name === "uvx" || name === "uv") {
    if (!supported()) throw new Error("uvx is not available for this computer");
    await uv(say);
    const own = uvEnv();
    return { command: UV_EXE, args: name === "uvx" ? ["tool", "run", ...args] : args, env: Object.fromEntries(Object.entries(own).filter(([k]) => k.startsWith("UV_"))) };
  }
  return { command, args, env: {} };
}
