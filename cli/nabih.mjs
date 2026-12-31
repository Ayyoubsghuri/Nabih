#!/usr/bin/env node
/**
 * Nabih in a terminal: open a folder, type "nabih", and talk to it. It works on the files of that folder.
 * This program only draws and reads the keyboard; the work is done by the engine (electron/engine.mjs), started in the background.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { hasArabic, ordersArabic, turned, typed } from "./arabic.mjs";
import { Screen } from "./screen.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf-8")).version;
const out = process.stdout;
const TTY = Boolean(process.stdin.isTTY && out.isTTY);
const COLOR = out.isTTY && !process.env.NO_COLOR;

// ------------------------------------------------------------------ drawing
const paint = (code) => (s) => (COLOR ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const orange = paint("38;2;255;122;20");
const sand = paint("38;2;255;205;160");
/** The colours of Nabih, from its light to its dark side. */
const FIRE = [[255, 236, 205], [255, 178, 92], [255, 122, 20], [226, 74, 8], [150, 32, 4]];
const fire = (x) => {
  const at = Math.max(0, Math.min(0.9999, x)) * (FIRE.length - 1);
  const [a, b] = [FIRE[Math.floor(at)], FIRE[Math.floor(at) + 1]];
  return paint(`38;2;${a.map((v, i) => Math.round(v + (b[i] - v) * (at % 1))).join(";")}`);
};
/** Letters that go from one colour of the fire to the other. */
const burning = (s, from = 0, to = 1) => [...s].map((c, i, all) => fire(from + ((to - from) * i) / Math.max(1, all.length - 1))(c)).join("");
/** The logo: the assistant, a head with two eyes that is also a speech bubble. */
const LOGO = [burning("▄▀█▀▄", 0, 0.75), burning("▀█▀▀▀", 0.2, 1)];
/** The line under the name: fire that goes out. A few steps only, it is drawn again with every line of the text. */
const embers = (n) => Array.from({ length: 16 }, (_, i) => fire(0.25 + (0.75 * i) / 15)("─".repeat(Math.floor(((i + 1) * n) / 16) - Math.floor((i * n) / 16)))).join("");
const dim = paint("2");
const bold = paint("1");
const red = paint("31");
const green = paint("32");
const yellow = paint("33");
/** Text from files, pages and commands must not be able to drive the terminal (colours, title, cursor). */
// eslint-disable-next-line no-control-regex
const clean = (s) => String(s ?? "").replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)?|\x1b\[[0-?]*[ -/]*[@-~]|\x1b./g, "").replace(/\r\n/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "");
const bare = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const width = (s) => {
  let n = 0;
  for (const c of bare(s)) {
    const p = c.codePointAt(0);
    if (/\p{M}|\u200d|\ufe0f/u.test(c)) continue;
    n += (p >= 0x1100 && p <= 0x115f) || (p >= 0x2e80 && p <= 0xa4cf) || (p >= 0xac00 && p <= 0xd7a3) || (p >= 0xff00 && p <= 0xff60) || p >= 0x1f300 ? 2 : 1;
  }
  return n;
};
const columns = () => Math.max(40, Math.min(out.columns || 100, 160));
const cut = (s, n) => (width(s) > n ? `${[...s].slice(0, Math.max(1, n - 1)).join("")}…` : s);
const top = { folder: "", model: "" };
/** The name, the model and the folder: they stay at the top of the window. */
const screen = new Screen(out, width, (n) => [
  cut2(`  ${LOGO[0]}  ${bold(burning("Nabih", 0, 0.6))} ${dim(VERSION)}`, top.model ? `${dim("   ")}${top.model} ${dim(`· ${state.effort} effort${state.readonly ? " · read-only" : ""}${state.yes ? "" : " · asks each step"}`)}` : "", n),
  cut2(`  ${LOGO[1]}  `, sand(cut(top.folder, n - 10)), n),
  embers(n),
]);
const cut2 = (a, b, n) => (width(a + b) <= n ? a + b : a);
const put = (s) => screen.write(s);
const print = (s = "") => put(`${s}\n`);

const inline = (s) =>
  s
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, t, u) => `[${t || "picture"}: ${decodeURI(u.replace(/\?v=\d+$/, "").replace(/^\/files\//, "").replace(/%(?![0-9a-f]{2})/gi, "%25"))}]`)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) => (t === u ? u : `${t} (${u.replace(/^\/files\//, "")})`))
    .replace(/\*\*([^*]+)\*\*/g, (_, t) => bold(t))
    .replace(/`([^`]+)`/g, (_, t) => sand(t));

/** The answer, drawn line by line as it arrives: titles, lists, tables. */
class Answer {
  rest = "";
  table = [];
  code = false;
  blank = true;
  push(t) {
    this.rest += clean(t);
    const lines = this.rest.split("\n");
    this.rest = lines.pop();
    lines.forEach((l) => this.line(l));
  }
  line(l) {
    if (/^\s*\|.*\|\s*$/.test(l) && !this.code) return void this.table.push(l);
    this.drawTable();
    if (/^\s*```/.test(l)) return void (this.code = !this.code);
    if (!l.trim()) {
      if (!this.blank) print();
      return void (this.blank = true);
    }
    this.blank = false;
    if (this.code) return print(`  ${sand(l)}`);
    const h = /^#{1,6}\s+(.*)$/.exec(l);
    print(`  ${h ? orange(bold(bare(inline(h[1])))) : /^\s*([-*_])\1{2,}\s*$/.test(l) ? dim("─".repeat(30)) : inline(l.replace(/^(\s*)[*-]\s+/, "$1• "))}`);
  }
  drawTable() {
    if (!this.table.length) return;
    const rows = this.table.map((l) => l.trim().slice(1, -1).split("|").map((c) => bare(inline(c.trim()))));
    this.table = [];
    const head = rows[1]?.every((c) => /^:?-+:?$/.test(c));
    const data = rows.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
    const n = Math.max(...data.map((r) => r.length));
    let w = Array.from({ length: n }, (_, i) => Math.max(3, ...data.map((r) => width(r[i] ?? ""))));
    const room = columns() - 4 - 3 * n;
    while (w.reduce((a, b) => a + b, 0) > room && Math.max(...w) > 6) w[w.indexOf(Math.max(...w))]--;
    data.forEach((r, i) => {
      const cells = w.map((x, j) => {
        const c = cut(r[j] ?? "", x);
        return (head && i === 0 ? bold(c) : c) + " ".repeat(Math.max(0, x - width(c)));
      });
      print(`  ${cells.join(dim(" │ "))}`);
      if (head && i === 0) print(`  ${dim(w.map((x) => "─".repeat(x)).join("─┼─"))}`);
    });
    this.blank = false;
  }
  end() {
    if (this.rest) this.line(this.rest);
    this.rest = "";
    this.drawTable();
  }
}

/** One moving line at the bottom while something is going on. */
const spin = {
  timer: null,
  text: "",
  start(text) {
    this.text = text;
    if (!TTY || this.timer) return;
    let i = 0;
    const t0 = Date.now();
    this.timer = setInterval(() => {
      const s = Math.round((Date.now() - t0) / 1000);
      put(`\r\x1b[2K${fire(0.35 + 0.3 * Math.sin(i / 2))("◐◓◑◒"[i++ % 4])} ${dim(cut(`${this.text}${s > 2 ? ` ${s} s` : ""}${onKey ? "  (Esc to stop)" : ""}`, columns() - 4))}`);
    }, 120);
  },
  stop() {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
    put("\r\x1b[2K");
  },
};

// ------------------------------------------------------------------ keyboard
const past = [];
let files = [];
const COMMANDS = {
  "/help": "this list",
  "/files": "the files of the folder",
  "/undo": "put the folder back as it was before the last request",
  "/history": "what was changed, request by request",
  "/readonly": "look only: nothing can be changed (again to allow changes)",
  "/yes": "ask before every step, or only before it deletes, closes, sends or pays (as at the start)",
  "/model": "choose the model with the arrow keys (/models is the same)",
  "/darija": "another model that puts the Darija of a recording into standard Arabic: /darija, /darija install (Atlas-Chat 9B), /darija off",
  "/key": "use Claude, ChatGPT or Grok with your API key (/key claude, /key claude remove); /key notion: the key of a service",
  "/apps": "the programs and services Nabih can use: /apps edit video looks for one, /apps remove notion",
  "/skills": "the ways of working Nabih has saved (/skills remove <name>)",
  "/tools": "your own Python tools: /tools shows them, /tools off <name>, /tools on <name>",
  "/learn": "save how this work was done, to do it the same way next time",
  "/gguf": "add a model from a .gguf file or a page of Hugging Face",
  "/effort": "how much work: low (a quick draft), medium (planned and checked), max (each page one by one)",
  "/think": "show or hide the thinking",
  "/arabic": "when Arabic is written backwards: turn it the other way",
  "/scan": "the reader of scanned pages and tables (PaddleOCR-VL 1.8): install it, or /scan remove",
  "/docling": "the exact reader of PDF files: install it, /docling card (on the graphics card), or /docling remove",
  "/gpu": "the graphics card for transcriptions and the Arabic voice: /gpu, /gpu on, /gpu off",
  "/engine": "what runs the models of this computer: /engine ollama, /engine llama (llama.cpp), /engine test (which is quicker)",
  "/open": "open the folder, or a file: /open report.docx",
  "/browser": "show Nabih's browser window",
  "/resume": "continue the last conversation of this folder",
  "/new": "start a new conversation",
  "/clear": "clear the screen",
  "/exit": "leave",
};
const complete = (line) => {
  if (line.startsWith("/") && !line.includes(" ")) return [Object.keys(COMMANDS).filter((c) => c.startsWith(line)), line];
  const word = /[^\s"']*$/.exec(line)[0].replace(/^@/, "");
  return [word ? files.filter((f) => f.toLowerCase().startsWith(word.toLowerCase()) || path.posix.basename(f).toLowerCase().startsWith(word.toLowerCase())).slice(0, 40).map((f) => (/\s/.test(f) ? `"${f}"` : f)) : [], word];
};
/** readline writes from left to right and puts its cursor there: with Arabic in the line, both are done here. */
function arabicTyping(rl, prompt) {
  const seen = () => typed(rl.line, rl.cursor, width, width(prompt), out.columns || 100);
  const write = rl._writeToOutput.bind(rl);
  const refresh = rl._refreshLine.bind(rl);
  let drawing = false;
  const place = () => {
    const at = seen()?.column ?? null;
    if (at !== null) readline.cursorTo(out, at);
  };
  rl._writeToOutput = (s) => {
    if (!hasArabic(rl.line) || /[\r\n]/.test(s) || (drawing && s.length < 2)) return write(s);
    if (s === `${prompt}${rl.line}`) return write(`${prompt}${seen()?.text ?? rl.line}`);
    if (drawing) return write(s);
    rl._refreshLine();
  };
  rl._refreshLine = () => {
    drawing = true;
    refresh();
    drawing = false;
    place();
  };
  // The arrow keys only move the cursor.
  process.stdin.on("keypress", place);
  rl.on("close", () => process.stdin.off("keypress", place));
}
/** One line of the user; null = leave. Several pasted lines are one message. */
function readLine(prompt, keep = true) {
  screen.room(4);
  screen.typing(true);
  return new Promise((resolve) => {
    const done = (v) => {
      screen.onResize = null;
      screen.typing(false);
      if (screen.on) print(v === null ? prompt : `${prompt}${v}`);
      resolve(v);
    };
    const rl = readline.createInterface({ input: process.stdin, output: out, terminal: true, history: [...past], historySize: 200, completer: complete, prompt });
    if (screen.turn) arabicTyping(rl, prompt);
    const got = [];
    let timer;
    let leave = false;
    let over = false;
    const end = (v) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      rl.close(); // it takes its own listeners off the keyboard
      done(v);
    };
    screen.onResize = () => {
      screen.typing(true);
      rl.prompt(true);
    };
    if (screen.on) process.stdin.on("keypress", again);
    function again(_, k) {
      // Ctrl+L: readline clears everything, the name included.
      if (k?.ctrl && k.name === "l") setImmediate(() => (screen.paint(), screen.onResize?.()));
    }
    rl.on("close", () => process.stdin.off("keypress", again));
    rl.on("line", (l) => {
      got.push(l);
      clearTimeout(timer);
      timer = setTimeout(() => {
        const text = got.join("\n").trim();
        if (keep && text && past[0] !== text && got.length === 1) past.unshift(text);
        end(text);
      }, 40);
    });
    rl.on("SIGINT", () => {
      if (rl.line) {
        out.write("\n");
        rl.write(null, { ctrl: true, name: "e" });
        rl.write(null, { ctrl: true, name: "u" });
        leave = false;
        return rl.prompt();
      }
      if (leave) return end(null);
      leave = true;
      out.write(`${dim("\n  Press Ctrl+C again, or type /exit, to leave.")}\n`);
      rl.prompt();
    });
    rl.on("close", () => end(null));
    rl.prompt();
  });
}
/** Keys pressed while Nabih works. */
let onKey = null;
function keys(on) {
  if (!TTY) return;
  if (on) {
    process.stdin.setRawMode(true);
    process.stdin.off("data", key); // a list or a question can open during the work: never two listeners
    process.stdin.on("data", key);
    process.stdin.resume();
  } else {
    // The keyboard stays in raw mode until the end (leave): on Windows, a moment in line mode swallows the next line typed.
    process.stdin.off("data", key);
    process.stdin.pause();
  }
}
const key = (b) => onKey?.(b.toString("utf-8"));

// ------------------------------------------------------------------ the engine
const KEY = crypto.randomBytes(24).toString("hex");
let port = 0;
let engine = null;
let engineEnded = false;
const readyDir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih-"));
const readyFile = path.join(readyDir, "ready.json");

function program() {
  if (process.env.NABIH_ENGINE) return [process.env.NABIH_ENGINE, [ROOT]];
  // Installed: <folder>\Nabih.exe with this file in <folder>\resources\app\cli.
  const exe = path.resolve(ROOT, "..", "..", process.platform === "win32" ? "Nabih.exe" : "nabih");
  if (path.basename(ROOT) === "app" && fs.existsSync(exe)) return [exe, []];
  // From source.
  try {
    const dir = path.join(ROOT, "node_modules", "electron");
    const local = path.join(dir, "dist", fs.readFileSync(path.join(dir, "path.txt"), "utf-8").trim());
    if (fs.existsSync(local)) return [local, [ROOT]];
  } catch {
    /* no Electron here */
  }
  return [process.execPath, [path.join(ROOT, "electron", "engine.mjs")]];
}
const LOG = path.join(os.homedir(), ".nabih-terminal.log");
let endedWith = null;
let engineFolder = "";
/** The engine stopped by itself: start it again, the conversation goes on. */
async function revive() {
  const code = endedWith;
  try {
    await startEngine(engineFolder);
    print(`  ${dim(`Nabih's engine had stopped (code ${code}); it is started again. Ask again. Details: ${LOG}`)}`);
    return true;
  } catch (e) {
    print(`  ${red("✖")} Nabih's engine stopped (code ${code}) and does not start again: ${e?.message ?? e}`);
    return false;
  }
}
async function startEngine(folder) {
  engineFolder = folder;
  const [exe, args] = program();
  const env = { ...process.env, NABIH_TERMINAL: "1", NABIH_WORK_DIR: folder, NABIH_KEY: KEY, NABIH_PARENT: String(process.pid), NABIH_READY_FILE: readyFile, ELECTRON_NO_ATTACH_CONSOLE: "1" };
  delete env.ELECTRON_RUN_AS_NODE;
  fs.rmSync(readyFile, { force: true });
  // What the engine says if it stops (kept on this computer only).
  let log = "ignore";
  try {
    log = fs.openSync(LOG, "w");
  } catch {
    /* without it */
  }
  engine = spawn(exe, args, { cwd: os.tmpdir(), env, stdio: process.env.NABIH_DEBUG ? ["ignore", "inherit", "inherit"] : ["ignore", log, log], windowsHide: true });
  if (typeof log === "number") fs.closeSync(log);
  engineEnded = false;
  let failed = null;
  engine.on("error", (e) => (failed = e.message));
  const mine = engine;
  engine.on("exit", (code, signal) => mine === engine && ((engineEnded = true), (endedWith = signal ?? code)));
  for (let i = 0; i < 600; i++) {
    if (fs.existsSync(readyFile)) {
      const r = JSON.parse(fs.readFileSync(readyFile, "utf-8"));
      if (r.error) throw new Error(r.error);
      port = r.port;
      return;
    }
    if (failed || engineEnded) throw new Error(failed ?? "Nabih's engine stopped at once");
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("Nabih's engine did not answer in a minute");
}
function leave(code = 0) {
  spin.stop();
  screen.end();
  if (process.stdin.isTTY) process.stdin.setRawMode(false);
  // On Windows a kill leaves it no time to free the memory of the model: it sees within two seconds that the terminal is gone, and ends by itself.
  try {
    if (process.platform !== "win32" || !port) engine?.kill();
  } catch {
    /* already stopped */
  }
  fs.rmSync(readyDir, { recursive: true, force: true });
  process.exit(code);
}
const call = async (url, body, signal) => {
  const r = await fetch(`http://127.0.0.1:${port}${url}`, { method: body ? "POST" : "GET", headers: { "x-nabih-key": KEY, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined, signal });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
  return r;
};
const folder = async (action, more = {}) => (await call("/api/folder", { action, ...more })).json();

// ------------------------------------------------------------------ one request
const state = { model: "", darija: "", effort: "medium", think: true, readonly: false, yes: true, sure: false, messages: [], session: "" };
/** Each conversation is kept under its own name (search_past finds it again). */
const newSession = () => (state.session = `${new Date().toISOString().slice(0, 19).replace(/\D/g, "")}-${crypto.randomBytes(3).toString("hex")}`);
newSession();
const CONFIG = path.join(os.homedir(), ".nabih-terminal.json");
try {
  const c = JSON.parse(fs.readFileSync(CONFIG, "utf-8"));
  Object.assign(state, { model: String(c.model ?? ""), darija: String(c.darija ?? ""), effort: /^(low|medium|max)$/.test(c.effort) ? c.effort : c.more === true ? "max" : c.fast === true ? "low" : "medium", think: c.think !== false, yes: c.ask !== true, ...(typeof c.arabic === "boolean" ? { arabic: c.arabic } : {}) });
} catch {
  /* first time */
}
const saveConfig = () => {
  try {
    fs.writeFileSync(CONFIG, JSON.stringify({ model: state.model, effort: state.effort, think: state.think, ask: !state.yes, arabic: state.arabic, darija: state.darija }));
  } catch {
    /* kept for this time only */
  }
};

const short = (v) => (typeof v === "string" ? v : Array.isArray(v) ? (v.every((x) => typeof x === "string") ? v.join(", ") : `${v.length} items`) : v && typeof v === "object" ? JSON.stringify(v) : String(v));
const argLine = (a) => a?.description && Object.keys(a).length === 1 ? short(a.description).replace(/\s+/g, " ").slice(0, 90) : Object.entries(a ?? {}).filter(([, v]) => v !== "" && v !== undefined && v !== null).map(([k, v]) => `${k}=${short(v).replace(/\s+/g, " ").slice(0, 60)}`).join("  ");

async function confirm(q) {
  spin.stop();
  const c = q.danger ? red : yellow;
  print(`\n${c("▌")} ${bold(clean(q.title))}`);
  for (const l of clean(q.detail).split("\n")) print(`${c("▌")}   ${l}`);
  // Alone (a scheduled request, a pipe) it takes --yes: nobody sees what is done.
  if (state.yes && (state.sure || (TTY && !state.task)) && !q.danger && !q.must) return print(`${c("▌")} ${dim("yes · auto")}`), { ok: true };
  if (state.task) return print(`${c("▌")} ${dim("not done: a scheduled request cannot be given a yes")}`), { ok: false };
  if (!TTY) return print(`${c("▌")} ${dim("not done: nobody can answer here (run nabih without a pipe)")}`), { ok: false };
  const all = q.always && !q.danger ? clean(q.always) : "";
  put(`${c("▌")} Do it? ${bold("y")} = yes, ${bold("n")} = no${all ? `, ${bold("a")} = always for ${cut(all, 50)} (until Nabih is closed)` : ""}  `);
  const said = await new Promise((done) => {
    onKey = (k) => {
      // Only a key pressed now counts, not text pasted before.
      if (/^(y|o|ن|غ)$/i.test(k)) done("yes");
      else if (all && /^(a|ش)$/i.test(k)) done("always");
      else if (/^(n|ى|\x1b|\r|\n|\x03)$/i.test(k)) done("no");
    };
  });
  print(said === "no" ? red("no") : green(said));
  return { ok: said !== "no", always: said === "always" };
}
/** A question of Nabih in the middle of the work: an answer of the list, or the user's own words. */
async function question(q) {
  spin.stop();
  print(`\n${orange("▌")} ${bold(clean(q.title))}`);
  if (state.task || !TTY) return print(`${orange("▌")} ${dim("nobody can answer here: Nabih decides")}`), { ok: false };
  const choices = (q.choices ?? []).map(clean);
  if (choices.length) {
    const i = await pick("Your answer", [...choices, dim("Something else…")]);
    if (i !== null && i < choices.length) return print(`${orange("▌")} ${green(choices[i])}`), { ok: true, text: choices[i] };
    if (i === null) return print(`${orange("▌")} ${dim("no answer")}`), { ok: false };
  }
  onKey = null;
  keys(false);
  const text = await readLine(`${orange("▌")} `, false).catch(() => null);
  return text?.trim() ? { ok: true, text: text.trim() } : { ok: false };
}

async function request(text) {
  state.messages.push({ role: "user", content: text });
  const stop = new AbortController();
  // What is typed while Nabih works is the start of the next line, it is not lost.
  let early = "";
  const watch = () => (onKey = (k) => {
    if (k === "\x1b" || k === "\x03") stop.abort();
    else if (!k.startsWith("\x1b")) early += k;
  });
  keys(true);
  watch();
  const answer = new Answer();
  let said = "";
  let mode = "";
  let problem = "";
  let changes = null, used = null, took = "";
  let lastThought = "";
  let held = "";
  const to = (m) => {
    spin.stop();
    if (mode === m) return;
    if (mode === "answer") answer.end();
    if (mode === "think") print();
    if (mode && m) print();
    if (m === "answer") answer.blank = true;
    mode = m;
  };
  spin.start("Thinking");
  try {
    const res = await call("/api/chat", { messages: state.messages, session: state.session, settings: { model: state.model || undefined, darijaModel: state.darija || undefined, thinkingLevel: state.effort === "low" ? "low" : "medium", effort: state.effort } }, stop.signal);
    const dec = new TextDecoder();
    let buf = "";
    for await (const part of res.body) {
      buf += dec.decode(part, { stream: true });
      const blocks = buf.split("\n\n");
      buf = blocks.pop();
      for (const b of blocks) {
        if (!b.startsWith("data: ")) continue;
        const e = JSON.parse(b.slice(6));
        if (e.type === "reasoning_start") {
          if (state.think && mode !== "think") to("think");
          if (!state.think) spin.start("Thinking");
        } else if (e.type === "reasoning_delta") {
          if (e.replace) continue; // a progress: the terminal keeps its first line
          const t = clean(e.text);
          if (state.think && out.isTTY) {
            to("think");
            // Empty lines are written when text follows them, one at most.
            const all = held + t;
            const end = /\s*$/.exec(all)[0];
            held = end;
            const body = (lastThought ? all : all.trimStart()).slice(0, end ? -end.length : undefined);
            if (body.trim()) put(dim(`${lastThought ? "" : "  "}${body.replace(/\n\s*\n/g, "\n\n").replace(/\n(?=[^\n])/g, "\n  ")}`)), (lastThought = body);
          } else spin.text = `Thinking: ${(lastThought = (lastThought + t).slice(-300)).split("\n").pop().slice(-60)}`;
        } else if (e.type === "reasoning_done") {
          if (mode === "think") to("");
          lastThought = held = "";
          spin.start("Working");
        } else if (e.type === "tool_call") {
          to("tool");
          if (e.toolCall.name === "show_plan" || e.toolCall.name === "ask_user") continue;
          print(`${orange("●")} ${bold(e.toolCall.displayName)} ${dim(cut(clean(argLine(e.toolCall.arguments)), columns() - width(e.toolCall.displayName) - 4))}`);
          spin.start(e.toolCall.displayName);
        } else if (e.type === "tool_status") {
          // An address to open (a sign-in) stays on the screen, whole.
          if (/https?:\/\/\S{50,}/.test(e.text) && /sign in/.test(e.text)) to("tool"), print(`  ${clean(e.text)}`), spin.start("Working");
          else spin.text = cut(clean(e.text), columns() - 8);
        } else if (e.type === "tool_result") {
          to("tool");
          const ok = e.toolCall.status === "completed";
          // What is said to the model only is left out.
          const lines = clean(e.toolCall.result?.output ?? "").split("\n").filter((l) => l.trim() && !/^(The slides are shown to you|Shown to you in the next message)/.test(l) && !(e.toolCall.name === "create_presentation" && l.startsWith("NOTE:")));
          if (e.toolCall.name === "show_plan" && ok) {
            // The whole plan is drawn, each step with its state.
            for (const l of lines) {
              const [, s, t] = /^\[(.)\] (.*)$/.exec(l) ?? [];
              print(t === undefined ? `${orange("●")} ${bold(cut(l, columns() - 4))}` : `  ${s === "✓" ? green("✓") : s === "→" ? orange("→") : s === "!" ? red("!") : dim("·")} ${s === "✓" ? dim(cut(t, columns() - 6)) : cut(t, columns() - 6)}`);
            }
            spin.start("Working");
            continue;
          }
          if (e.toolCall.name === "ask_user") {
            spin.start("Working");
            continue;
          }
          const secs = e.toolCall.durationMs > 1500 ? dim(` ${(e.toolCall.durationMs / 1000).toFixed(1)} s`) : "";
          lines.slice(0, ok ? 3 : 2).forEach((l, i) => print(`  ${dim(i ? " " : "└")} ${(ok ? dim : red)(cut(l, columns() - 8))}${i ? "" : secs}`));
          if (lines.length > 3 && ok) print(`    ${dim(`… ${lines.length - 3} more lines`)}`);
          spin.start("Thinking");
        } else if (e.type === "text_delta") {
          to("answer");
          said += e.text;
          answer.push(e.text);
        } else if (e.type === "confirm") {
          to("tool");
          early = "";
          const reply = await (e.words ? question(e) : confirm(e));
          keys(true);
          watch();
          await call("/api/confirm", { id: e.id, ...reply });
          spin.start("Working");
        } else if (e.type === "error") problem = clean(e.error);
        else if (e.type === "changes") changes = e;
        else if (e.type === "done") (used = e.used), (took = e.took);
      }
    }
  } catch (e) {
    // The connection breaks a moment before the end of the engine is known.
    if (!stop.signal.aborted && /terminated|fetch failed|ECONN|socket/i.test(`${e?.message} ${e?.cause?.code}`)) for (let i = 0; i < 20 && !engineEnded; i++) await new Promise((r) => setTimeout(r, 100));
    if (!stop.signal.aborted) problem = engineEnded ? "Nabih's engine stopped during this request." : e?.message ?? String(e);
  }
  to("");
  spin.stop();
  onKey = null;
  keys(false);
  if (early && TTY && !stop.signal.aborted && !state.task) process.stdin.unshift(Buffer.from(early));
  if (stop.signal.aborted) {
    print(yellow("  Stopped."));
    // What was already changed is known a moment later.
    await new Promise((r) => setTimeout(r, 400));
    print(dim("  /history shows what was changed, /undo puts it back."));
  }
  if (problem) print(`${red("  ✖")} ${problem}`);
  if (changes) {
    print();
    const show = (l, sign, c) => l.slice(0, 12).forEach((f) => print(`  ${c(sign)} ${clean(f)}`)) ?? (l.length > 12 && print(dim(`    … ${l.length - 12} more`)));
    show(changes.created, "+", green);
    show(changes.changed, "~", yellow);
    show(changes.moved, "→", sand);
    show(changes.deleted, "-", red);
    print(dim("  /undo puts everything back"));
  }
  if (used) print(dim(`  ${tokensSaid(used)}`));
  if (took) print(dim(`  ${took}`));
  if (said.trim()) state.messages.push({ role: "assistant", content: said });
  else state.messages.pop();
  void folder("save", { messages: state.messages, session: state.session, model: state.model }).catch(() => {});
  void refresh();
  if (state.task?.open && changes?.created.length) await folder("open", { path: changes.created[0] }).catch(() => {});
  return !problem && !stop.signal.aborted;
}
/** What the answer used at the provider. */
const thousands = (n) => (n < 1000 ? String(n) : n < 99_500 ? `${(n / 1000).toFixed(1)}k` : n < 1e6 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}M`);
const tokensSaid = (u) => `${thousands(u.read)} tokens read${u.cached ? ` (${Math.round((100 * u.cached) / u.read)}% from the cache, much cheaper)` : ""}, ${thousands(u.wrote)} written, ${u.calls} call${u.calls > 1 ? "s" : ""}`;
let asked = 0;
const refresh = async () => {
  const n = ++asked;
  const r = await folder("files").catch(() => null);
  if (r && n === asked) files = r.files;
};

// ------------------------------------------------------------------ commands
function useModel(name) {
  state.model = top.model = name;
  saveConfig();
  screen.top3();
  print(`  Model: ${bold(name)}`);
  if (/^(claude|openai|xai):/.test(name)) void aged(name);
}
/** A model that was replaced since: its name does not say so, and the work it does is weaker. */
async function aged(name, older) {
  older ??= (await call(`/api/health?model=${encodeURIComponent(name)}`).then((r) => r.json()).catch(() => ({}))).older;
  if (older) print(`  ${yellow(`This model is from ${older.year}.`)} ${dim("Your key also gives")} ${older.newer}${dim(", newer and much better at whole pieces of work: /model")}`);
}
/** A model dropped on the window writes its path, alone. */
const isModelPath = (t) => /^(["']?)([a-z]:[\\/]|\\\\|~?\/|\.{1,2}[\\/])[^"'\n]*\.gguf\1$/i.test(t) && !COMMANDS[t.split(/\s/)[0].toLowerCase()];
/** Adds a model from a .gguf file or a page of Hugging Face, then uses it. */
async function addGguf(source, use = useModel) {
  const get = async (body) => (await (await call("/api/gguf", body)).json()).state;
  let s = await get({ source });
  let stopped = false;
  onKey = (k) => (k === "\x1b" || k === "\x03") && (stopped = true);
  keys(true);
  spin.start(s.step || "Looking at the model");
  while (s.status === "working") {
    spin.text = `${s.step}: ${cut(s.label, 40)}${s.total ? `  ${Math.floor((100 * s.done) / s.total)}% of ${(s.total / (s.step.startsWith("Download") ? 1 : 2) / 1e9).toFixed(1)} GB` : ""}`;
    await new Promise((r) => setTimeout(r, 300));
    if (stopped) s = await get({ action: "stop" });
    if (stopped) break;
    s = await get();
  }
  spin.stop();
  onKey = null;
  keys(false);
  if (stopped) return print("  Stopped. The model is not added.");
  if (s.status === "error") return print(`  ${red(s.error)}`);
  if (!s.works) return print(`  ${yellow(s.note)}`);
  print(`  ${green("The model is added.")} ${/^(https?:|hugg|hf\.)/i.test(source) ? "" : dim("Ollama keeps its own copy: the .gguf file can be deleted.")}`);
  if (s.note) print(dim(`  ${s.note}`));
  use(s.model);
  return true;
}
/** One line typed or pasted without showing it: it goes to no history. null = Esc. */
async function secret(title) {
  if (!TTY) return null;
  let text = "";
  const show = () => (spin.text = `${title}: paste it, then Enter${text ? `  (${text.length} characters)` : ""}`);
  keys(true);
  const got = await new Promise((done) => {
    onKey = (chunk) => {
      for (const k of chunk.replace(/\x1b\[20[01]~/g, "").match(/\x1b[[O][A-Z~\d;]*[A-Z~]?|[\s\S]/g) ?? []) {
        if (k === "\r" || k === "\n") {
          if (text) return done(text);
        } else if (k === "\x1b" || k === "\x03") return done(null);
        else if (k === "\x7f" || k === "\b") text = text.slice(0, -1);
        else if (/^[\x21-\x7e]$/.test(k)) text += k;
      }
      show();
    };
    show();
    spin.start(spin.text);
  });
  spin.stop();
  onKey = null;
  keys(false);
  return got;
}
/** /key: the API key of Claude, ChatGPT or Grok. It is never shown, and stays on this computer. */
async function apiKey(arg) {
  const { providers } = await (await call("/api/models")).json();
  const [who = "", what = ""] = arg.toLowerCase().split(/\s+/);
  let p = who && providers.find((x) => [x.id, x.name.toLowerCase(), x.company.toLowerCase()].includes(who));
  if (who && !p) return appKey(who, what);
  if (!TTY) return print(providers.map((x) => `  ${x.key ? orange("●") : " "} ${x.name}  ${dim(x.key ? "has a key" : `no key: set ${x.variable}`)}`).join("\n"));
  if (!p) {
    const i = await pick("Use with your API key", providers.map((x) => `${x.name}${dim(`  ${x.company}${x.key ? "  has a key" : ""}`)}`));
    if (i === null) return print(dim("  Nothing changed."));
    p = providers[i];
  }
  if (what === "remove") {
    if (p.key === "env") return print(`  This key comes from ${p.variable}: remove it there.`);
    await call("/api/keys", { provider: p.id, action: "remove" });
    return print(`  The ${p.name} key is removed.`);
  }
  print(`  ${dim(`A key is made at ${p.keyPage}`)}\n  ${dim(`Your messages and what Nabih reads in your files are then sent to ${p.company}, which bills your key.`)}`);
  const key = await secret(`${p.name} API key`);
  if (!key) return print(dim("  Nothing changed."));
  spin.start("Trying the key");
  const r = await call("/api/keys", { provider: p.id, key }).then((x) => x.json(), (e) => ({ error: e.message }));
  spin.stop();
  if (r.error) return print(`  ${red(r.error)}`);
  print(`  ${green("The key is saved on this computer.")} ${r.note ? dim(r.note) : ""}`);
  if (r.model) useModel(r.model);
  else print(`  Choose the model by its name: ${orange(`/model ${p.id}:<name>`)}`);
}
/** /key <name>: the key of a program or an online service. The model never sees it. */
async function appKey(who, what) {
  const s = await folder("app_key", { name: who }).catch((e) => ({ error: e.message }));
  if (s.error) return print(`  ${red(s.error)}`);
  const title = clean(s.title);
  if (what === "remove") {
    if (!s.has) return print(`  No key is kept for ${title}.`);
    await folder("app_key", { name: who, key: null });
    return print(`  The key of ${title} is removed.`);
  }
  if (!TTY) return print(`  ${title}: ${s.has ? "has a key" : "no key"}`);
  if (!s.known) print(`  ${yellow(`${title} is not in Nabih's list.`)} ${dim("Its key is kept under this name; you are asked each time before it is sent anywhere.")}`);
  else print(dim(`  ${title}${s.site ? `  ${clean(s.site)}` : ""}\n  The key stays on this computer and is only given to this program or service. The model does not see it.`));
  const key = await secret(`Key of ${title}`);
  if (!key) return print(dim("  Nothing changed."));
  const r = await folder("app_key", { name: who, key }).catch((e) => ({ error: e.message }));
  print(r.error ? `  ${red(r.error)}` : `  ${green(`The key of ${title} is saved.`)} ${dim(`/key ${who} remove takes it away.`)}`);
}
/** /apps: the programs and services Nabih can use. */
async function apps(arg) {
  const [, remove] = /^remove\s+(.+)$/i.exec(arg) ?? [];
  if (remove) {
    const { gone } = await folder("apps", { remove });
    return print(gone ? `  ${clean(gone)} is taken away, with its key and sign-in.` : `  ${red(`${cut(remove, 40)} is not connected.`)}`);
  }
  if (arg) return print((await folder("apps", { words: arg })).text.split("\n").map((l) => `  ${/^\s*→/.test(l) ? dim(clean(l)) : clean(l)}`).join("\n"));
  const { services, here, known } = await folder("apps");
  print(`  ${bold("Programs Nabih can drive on this computer")}\n  ${here.length ? here.map(clean).join(", ") : dim("none found yet")}`);
  print(`\n  ${bold("Online services and others you connected")}`);
  for (const s of services) print(`  ${s.connected ? orange("●") : " "} ${clean(s.name)}  ${dim(cut(clean(s.what), columns() - 30))}${s.key ? dim("  key") : ""}${s.signed ? dim("  signed in") : ""}`);
  if (!services.length) print(dim("  none yet: say for example \"connect to notion\""));
  print(dim(`\n  ${known} are known: ${bare(orange("/apps edit video"))} looks for one, /key <name> gives its key, /apps remove <name> takes it away.`));
}
/** /skills: the ways of working Nabih has saved. */
async function skillList(arg) {
  const [, remove] = /^remove\s+(.+)$/i.exec(arg) ?? [];
  const r = await folder("skills", remove ? { remove } : {});
  if (remove) return print(r.gone ? `  The skill ${clean(r.gone)} is deleted.` : `  ${red(`There is no skill ${cut(remove, 40)}.`)}`);
  for (const s of r.skills) print(`  ${orange(clean(s.name))}  ${dim(cut(clean(s.about), columns() - width(s.name) - 6))}`);
  if (!r.skills.length) print("  No skill is saved yet.");
  print(dim(`  ${"/learn"} saves what was just done as a skill. Skills made elsewhere (a folder with SKILL.md) go in:\n  ${clean(r.folder)}`));
}
/** /tools: the scripts of the user, in their folder. */
async function myTools(arg) {
  const [, how, name] = /^(on|off)\s+(.+)$/i.exec(arg) ?? [];
  const r = await folder("mytools", { make: true, ...(name ? { name, on: how.toLowerCase() === "on" } : {}) });
  if (name) print(r.done ? `  ${clean(r.done)}: ${how.toLowerCase()}` : `  ${red(`There is no tool ${cut(name, 40)}.`)}`);
  else {
    for (const t of r.tools) print(`  ${t.on ? orange("●") : dim("○")} ${clean(t.title)}  ${dim(cut(clean(t.about || "it does not say what it does"), columns() - width(t.title) - 9))}`);
    if (!r.tools.length) print("  You have no tool of your own yet.");
    print(dim(`  Put your Python scripts here (_example.py shows how). They stay on this computer:\n  ${clean(r.folder)}`));
  }
}
/** The .gguf files of this computer, to choose one. */
async function chooseGguf() {
  spin.start("Looking for .gguf files");
  const all = (await (await call("/api/gguf?find=1")).json()).found ?? [];
  spin.stop();
  const found = all.filter((f) => !f.added); // the others are in /model
  const how = `  ${orange("/gguf C:\\...\\model.gguf")}   a file\n  ${orange("/gguf huggingface.co/...")}      a page of Hugging Face`;
  if (!found.length && all.length) return print(`  The .gguf files found here are all added: ${orange("/model")} to choose one.\n${how}`);
  if (!found.length) return print(`  No .gguf file in this folder, Downloads, Documents, Desktop or LM Studio.\n${how}`);
  const line = (f) => `${clean(f.name)}${dim(`  ${(f.size / 1e9).toFixed(1)} GB  ${clean(f.folder)}`)}`;
  if (!TTY) return print(`${found.map((f) => `  ${line(f)}`).join("\n")}\n${how}`);
  const i = await pick("Choose the GGUF model", found.map(line));
  if (i === null) return print(`  Nothing added. You can also write:\n${how}`);
  await addGguf(found[i].path);
}
/** A list to move in with the arrow keys: Enter chooses, Esc leaves it. */
async function pick(title, items, at = 0) {
  const tall = Math.max(3, Math.min(items.length, 12, (out.rows || 30) - 9));
  screen.room(tall + 2);
  let from = 0;
  let drawn = false;
  const draw = () => {
    if (at < from) from = at;
    if (at >= from + tall) from = at - tall + 1;
    const more = (n, a) => (n > 0 ? dim(`  ${a} ${n} more`) : "");
    const lines = [
      `  ${bold(title)} ${dim("↑ ↓ to move, Enter to choose, Esc to leave")}`,
      ...items.slice(from, from + tall).map((x, k) => (from + k === at ? `  ${orange("❯")} ${bold(cut(bare(x), columns() - 6))}` : `    ${width(x) > columns() - 6 ? cut(bare(x), columns() - 6) : x}`)),
      `${more(from, "↑")}${more(items.length - from - tall, "↓")}`,
    ];
    out.write(`\x1b[?25l${drawn ? `\r\x1b[${lines.length - 1}A` : ""}${lines.map((l) => `\r\x1b[2K${screen.turn ? turned(l) : l}`).join("\r\n")}`);
    drawn = lines.length;
  };
  draw();
  keys(true);
  const chosen = await new Promise((done) => {
    onKey = (chunk) => {
      // Several presses can come together.
      for (const k of chunk.match(/\x1b[[O][A-Z~\d;]*[A-Z~]?|[\s\S]/g) ?? []) {
        if (/^\x1b[[O]A$|^k$/.test(k)) at = (at + items.length - 1) % items.length;
        else if (/^\x1b[[O]B$|^j$|^\t$/.test(k)) at = (at + 1) % items.length;
        else if (/^\x1b\[(H|1~|5~)$/.test(k)) at = k.includes("5") ? Math.max(0, at - tall) : 0;
        else if (/^\x1b\[(F|4~|6~)$/.test(k)) at = k.includes("6") ? Math.min(items.length - 1, at + tall) : items.length - 1;
        else if (k === "\r" || k === "\n") return done(at);
        else if (k === "\x1b" || k === "\x03" || k === "q") return done(null);
      }
      draw();
    };
  });
  onKey = null;
  keys(false);
  out.write(`\r\x1b[${drawn - 1}A\x1b[0J\x1b[?25h`);
  return chosen;
}
async function command(line) {
  const [name, ...rest] = line.split(/\s+/);
  const arg = rest.join(" ").replace(/^["'](.*)["']$/, "$1");
  switch (name.toLowerCase()) {
    case "/help":
    case "/?":
      for (const [c, d] of Object.entries(COMMANDS)) print(`  ${orange(c.padEnd(11))} ${d}`);
      print(dim("\n  Write what you want in Arabic, Darija, French or English. Examples:"));
      for (const x of ["organize these files by type", "rename all the photos to visit_{n}", "شنو كاين فهاد الملف budget.xlsx؟", "convertis tous les Word en PDF", "replace 2024 by 2025 in all the Word files", "find the duplicate files"]) print(`    ${sand(x)}`);
      print(dim("\n  Tab completes the names of files. Esc stops the work. Up arrow: your last requests."));
      return true;
    case "/files": {
      await refresh();
      files.slice(0, 80).forEach((f) => print(`  ${clean(f)}`));
      print(dim(`  ${files.length} file${files.length === 1 ? "" : "s"}${files.length > 80 ? " (80 shown)" : ""}`));
      return true;
    }
    case "/undo": {
      const { turns } = await folder("history");
      const t = turns[turns.length - 1];
      if (!t) return print("  Nothing to undo."), true;
      print(`  ${bold(clean(t.request))}`);
      print(dim(`  ${t.created.length} made, ${t.changed.length} changed, ${t.moved.length} moved, ${t.deleted.length} deleted`));
      const r = clean((await folder("undo")).text);
      print(`  ${r.startsWith("ERROR") ? red(r) : green(r)}`);
      await refresh();
      return true;
    }
    case "/history": {
      const { turns } = await folder("history");
      if (!turns.length) print("  Nothing was changed yet.");
      for (const t of turns.slice(-15)) {
        print(`  ${dim(new Date(t.at).toLocaleString())}  ${clean(cut(t.request.replace(/\n/g, " "), 70))}`);
        print(dim(`      + ${t.created.length}   ~ ${t.changed.length}   → ${t.moved.length}   - ${t.deleted.length}`));
      }
      return true;
    }
    case "/yes":
    case "/auto":
      state.yes = !state.yes;
      saveConfig();
      screen.top3();
      print(state.yes ? "  Safe steps run by themselves. Nabih asks before it deletes, closes, sends, pays or runs a risky command. /yes to be asked each time." : "  Nabih asks before each step. /yes to stop that.");
      return true;
    case "/readonly":
      if (state.system) return print("  This is a folder of Windows: it stays read-only."), true;
      state.readonly = !state.readonly;
      await folder("readonly", { on: state.readonly });
      screen.top3();
      print(state.readonly ? "  Read-only: Nabih looks, and changes nothing." : "  Nabih can change files again.");
      return true;
    case "/model":
    case "/models": {
      if (/\.gguf["']?$|^(https?:\/\/)?(huggingface|hf)\.co\//i.test(arg)) return await addGguf(arg), true;
      const { models = [], default: def, providers = [] } = await (await call("/api/models")).json();
      const kind = (m) => `${m.provider ? dim(`  ${providers.find((p) => p.id === m.provider)?.name ?? m.provider}, API${m.older ? `, older (${m.older.year})` : ""}`) : m.vision ? dim("  sees pictures") : ""}${m.tools === false ? dim("  simple model: Nabih guides it") : ""}`;
      if (arg) {
        const m = models.find((x) => x.name === arg) ?? models.find((x) => x.name.startsWith(arg) || x.label.startsWith(arg) || x.name.split(":").slice(1).join(":").startsWith(arg));
        const id = /^(claude|openai|xai):\S+$/.exec(arg)?.[1];
        // A model of a provider that is not in its list: its name is enough, with a key.
        if (!m && id) return providers.find((p) => p.id === id)?.key ? useModel(arg) : print(`  ${red("It needs an API key:")} /key ${id}`), true;
        if (!m) return print(`  ${red(`${arg} is not installed.`)} To install it: ollama pull ${arg}`), true;
        return useModel(m.name), true;
      }
      if (TTY) {
        const now = models.findIndex((m) => m.name === (state.model || def) || m.name === `${state.model || def}:latest`);
        const i = await pick("Choose the model", [...models.map((m) => `${m.label}${kind(m)}`), orange("+ Claude, ChatGPT, Grok with an API key"), orange("+ Add a GGUF model")], Math.max(0, now));
        if (i === models.length) await apiKey("");
        else if (i === models.length + 1) await chooseGguf();
        else if (i === null) print(dim("  Model not changed."));
        else useModel(models[i].name);
        return true;
      }
      for (const m of models) print(`  ${m.name === (state.model || def) ? orange("●") : " "} ${m.name}${kind(m)}`);
      print(dim(`  /model <name> to change it.${models.length ? "" : ` There is none yet: ollama pull <a model of ollama.com/library>, or /key`}`));
      return true;
    }
    case "/darija": {
      const { models = [] } = await (await call("/api/models")).json();
      const set = (name) => {
        state.darija = name;
        saveConfig();
        print(name ? `  Darija model: ${orange(name)}. ${dim("It puts the Darija of recordings into standard Arabic, once; your model does the rest. /darija off to stop it.")}${/^(claude|openai|xai):/.test(name) ? `\n  ${red("It is online:")} the text of your recordings leaves your computer.` : ""}` : "  No Darija model: the Darija stays as it was said.");
      };
      if (/^(off|none|same|no)$/i.test(arg)) return set(""), true;
      const atlas = models.find((x) => /atlas-chat-9b/i.test(x.name)), install = () => addGguf("huggingface.co/mradermacher/Atlas-Chat-9B-GGUF:Q4_K_M", set);
      if (/^install$/i.test(arg)) return atlas ? set(atlas.name) : await install(), true;
      if (arg) {
        const m = models.find((x) => x.name === arg) ?? models.find((x) => x.name.startsWith(arg) || x.label.startsWith(arg));
        return m ? set(m.name) : print(`  ${red(`${arg} is not installed.`)} To install it: ollama pull ${arg}`), true;
      }
      if (TTY) {
        const i = await pick("Choose the model for Darija", ["None", ...models.map((m) => `${m.label}${m.provider ? dim("  online") : ""}`), ...(atlas ? [] : ["Install Atlas-Chat 9B  5.8 GB"])], Math.max(0, models.findIndex((m) => m.name === state.darija) + 1));
        if (i > models.length) await install();
        else if (i !== null) set(i ? models[i - 1].name : "");
        return true;
      }
      return print(`  Darija model: ${state.darija || "none"}. ${dim("/darija <name>, /darija install, /darija off")}`), true;
    }
    case "/key":
    case "/keys":
      await apiKey(arg);
      return true;
    case "/apps":
      await apps(arg);
      return true;
    case "/skills":
      await skillList(arg);
      return true;
    case "/tools":
      await myTools(arg);
      return true;
    case "/learn":
      if (!state.messages.length && !arg) return print("  Do something first, then /learn saves how it was done. Or say what to learn: /learn how we name the files"), true;
      await request(`Save a skill with the tool skill (action save)${arg ? `, about: ${arg}` : ": the way the work of this conversation was done, so that it is done the same way next time"}. Write the general method, not the details of this one case: when to use it, the steps in order with the tools and exact commands that worked, the mistakes to avoid (those made here, and what the user corrected), and how to check the result. No key, password or personal detail in it.`);
      return true;
    case "/gguf":
      await (arg ? addGguf(arg) : chooseGguf());
      return true;
    case "/effort":
    case "/fast":
    case "/normal":
    case "/workmore": {
      const old = { "/fast": "low", "/normal": "medium", "/workmore": state.effort === "max" ? "medium" : "max" }[name.toLowerCase()], to = old ?? arg.trim().toLowerCase();
      const what = { low: "a quick draft, no plan and no check", medium: "planned, made, then checked", max: "each page planned, written and checked one by one; much slower, much better" };
      if (to && !Object.hasOwn(what, to)) return print(red("  /effort low, /effort medium or /effort max")), true;
      if (to) (state.effort = to), saveConfig(), screen.top3();
      print(`  Effort: ${state.effort} (${what[state.effort]}).${to ? "" : ` ${dim("/effort low, medium or max to change it.")}`}`);
      return true;
    }
    case "/think":
      state.think = !state.think;
      saveConfig();
      print(state.think ? "  The thinking is shown." : "  The thinking is hidden.");
      return true;
    case "/arabic":
      state.arabic = screen.turn = !screen.turn;
      saveConfig();
      screen.paint();
      print(`  Arabic is turned the other way: السلام عليكم. ${dim("/arabic again to go back.")}`);
      return true;
    case "/open": {
      const r = clean((await folder("open", { path: arg })).text);
      print(`  ${r.startsWith("ERROR") ? red(r) : r}`);
      return true;
    }
    case "/docling": {
      if (/^card( remove)?$/i.test(arg ?? "")) {
        const gone = /remove/i.test(arg);
        let c = await (await call("/api/docling/card", gone ? { action: "remove" } : undefined)).json();
        if (gone) return print(c.status === "no" ? "  Docling reads on the processor again." : `  ${red(c.error)}`), true;
        if (!c.card) return print("  No NVIDIA card was found: Docling reads on the processor."), true;
        if (c.status === "ready") return print(`  Docling reads PDF files on ${c.card}. ${dim("/docling card remove takes it away.")}`), c.last && print(dim(`  Last time: ${c.last}`)), true;
        if (c.error) print(`  ${red(c.error)}`);
        if (c.status !== "installing") c = await (await call("/api/docling/card", { action: "install" })).json();
        return print(`  Installing Docling for ${c.card} (2.2 GB, one time). ${dim(`It continues in the background; /docling card again shows how far it is. ${c.step}`)}`), true;
      }
      if (arg && !/^(remove|off|install|on)$/i.test(arg)) return print("  /docling installs it, /docling card puts it on the graphics card, /docling remove takes it away."), true;
      let s = await (await call("/api/docling", /^(remove|off)$/i.test(arg) ? { action: "remove" } : undefined)).json();
      if (s.status === "unsupported") return print("  Docling is not available for this computer: PDF files are read by the quick reader."), true;
      if (s.status === "ready") return print(`  Docling is installed: PDF files are read with their titles, tables and pictures, scans too. ${dim("/docling remove takes it away.")}`), true;
      if (/^(remove|off)$/i.test(arg)) return print(s.error && s.status !== "off" ? `  ${red(s.error)}` : "  Docling is removed. PDF files are read by the quick reader."), true;
      if (s.status !== "installing") s = await (await call("/api/docling", { action: "install" })).json();
      print(`  Installing Docling, the exact reader of PDF files (about 0.8 GB, one time). ${dim("You can go on working: it continues in the background.")}`);
      if (s.step) print(dim(`  ${s.step}  (/docling again shows how far it is)`));
      return true;
    }
    case "/scan": {
      if (arg && !/^(remove|off|install|on|best|normal)$/i.test(arg)) return print("  /scan installs it, /scan best reads more exactly (slower), /scan normal goes back, /scan remove takes it away."), true;
      if (/^(best|normal)$/i.test(arg)) {
        const s = await (await call("/api/scan", { action: arg.toLowerCase() })).json();
        return print(s.best ? "  Best accuracy is ON: every page is read fully and each table cell by cell. Slower." : "  Best accuracy is OFF: each table is read whole. Faster."), true;
      }
      const off = /^(remove|off)$/i.test(arg);
      let s = await (await call("/api/scan", off ? { action: "remove" } : undefined)).json();
      if (s.status === "unsupported") return print("  This computer cannot run it: scans are read by Docling alone."), true;
      if (off) return print(s.status !== "off" && s.error ? `  ${red(s.error)}` : "  PaddleOCR-VL is removed. Scans are read by Docling alone."), true;
      if (s.status === "ready") return print(`  PaddleOCR-VL 1.8 is installed: scanned pages and tables are read on this computer. Best accuracy is ${s.best ? "ON (tables cell by cell)" : "OFF (tables whole)"}. ${dim(s.best ? "/scan normal turns it off." : "/scan best reads more exactly (slower). /scan remove takes it away.")}`), true;
      if (s.status !== "installing") s = await (await call("/api/scan", { action: "install" })).json();
      print(`  Installing PaddleOCR-VL 1.8, the reader of scans (1.8 GB, one time). ${dim("You can go on working: it continues in the background.")}`);
      if (s.step) print(dim(`  ${s.step}  (/scan again shows how far it is)`));
      return true;
    }
    case "/engine": {
      const to = /^ollama$/i.test(arg) ? "ollama" : /^llama(\.?cpp)?$/i.test(arg) ? "llama" : "", names = { ollama: "Ollama", llama: "llama.cpp" };
      if (arg && !to && !/^test$/i.test(arg)) return print("  /engine shows it, /engine ollama or /engine llama changes it, /engine test tells which is quicker here."), true;
      let s = await (await call("/api/engine", to ? { use: to } : arg ? { test: true, model: state.model || undefined } : undefined)).json();
      if (s.error) return print(`  ${red(s.error)}`), true;
      if (!s.possible) return print("  Ollama runs your models. llama.cpp comes with the installed app for Windows."), true;
      if (!to && arg) {
        print(`  Both do the same work with ${s.test.model}. ${dim("It can take a few minutes with a big model.")}`);
        while (s.test.running) await new Promise((ok) => setTimeout(ok, 1000)), (s = await (await call("/api/engine")).json());
        for (const r of s.test.rows) print(`  ${names[r.engine]}: ${r.error ? red(r.error) : `writes ${r.write} and reads ${r.read} tokens a second`}`);
        return true;
      }
      print(`  ${names[s.use]} runs the models of this computer. ${dim(s.use === "llama" ? "It uses the models you have in Ollama." : "/engine llama changes to llama.cpp, /engine test compares them.")}`);
      for (const r of s.refused) print(dim(`  ${r.model} still uses Ollama: ${r.why}.`));
      return true;
    }
    case "/gpu": {
      if (arg && !/^(on|off)$/i.test(arg)) return print("  /gpu shows the graphics card, /gpu on uses it, /gpu off leaves it to the chat model."), true;
      const s = await (await call("/api/speech", arg ? { use: /off/i.test(arg) ? "cpu" : "auto" } : undefined)).json();
      const free = `${(s.free / 1024).toFixed(1)} of ${(s.total / 1024).toFixed(1)} GB free`;
      print(`  ${!s.engine ? "The speech engine is not here: it comes with the installed app." : !s.card ? "No graphics card found: transcriptions use the processor." : s.use === "cpu" ? `Off: transcriptions use the processor. ${dim("/gpu on uses " + s.card)}` : s.good === false ? `${s.card} is not used: ${s.why}. ${dim("/gpu on tries it again")}` : `${s.card} (${free})${s.good === null ? ": tried once with the next recording" : ": used for transcriptions and the Arabic voice"}. ${dim("/gpu off leaves it to the chat model")}`}`);
      if (s.last) print(dim(`  Last time: ${s.last}`));
      return true;
    }
    case "/browser":
      if (!(await folder("browser")).ok) print("  This needs the installed app.");
      return true;
    case "/resume":
      newSession();
      state.messages = (await folder("load")).messages;
      print(state.messages.length ? `  Continuing. The last request was: ${sand(clean(cut([...state.messages].reverse().find((m) => m.role === "user")?.content ?? "", 100)))}` : "  No conversation kept for this folder.");
      return true;
    case "/new":
      state.messages = [];
      newSession();
      print("  New conversation.");
      return true;
    case "/clear":
      screen.clear();
      return true;
    case "/exit":
    case "/quit":
    case "/q":
      return false;
  }
  print(`  ${red(`${name} is not a command.`)} /help shows them.`);
  return true;
}

// ------------------------------------------------------------------ start
const HELP = `Nabih ${VERSION} in a terminal: open a folder, type nabih, say what you want.

  nabih                      talk to Nabih about the files of this folder
  nabih "organize by type"   one request, then leave
  nabih gaia                 the GAIA test: 53 questions, then the score (nabih gaia 5: only five)
  nabih -c                   continue the last conversation of this folder
  type notes.txt | nabih "summarize"

  --folder <path>   another folder        --model <name>   another model
  --effort <level>  low, medium or max    --yes            agree to moves and renames (never to deletions or risky commands)
  --readonly        change nothing        --version, --help`;

async function main() {
  const args = process.argv.slice(2);
  const words = [];
  let where = process.cwd();
  let resume = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^(--help|-h|\/\?)$/.test(a)) return print(HELP), leave();
    if (/^(--version|-v)$/.test(a)) return print(VERSION), leave();
    // From the right click of the explorer ("%V."): the window waits for a key before it closes on a problem.
    if (a === "--window") {
      state.window = true;
      where = path.resolve(String(args[++i]).replace(/\.$/, ""));
    } else if (a === "--task") {
      // A scheduled request (schedule_task): nobody is there to say yes.
      const t = JSON.parse(fs.readFileSync(args[++i], "utf-8"));
      state.task = t;
      where = path.resolve(String(t.folder));
      words.push(String(t.request));
    } else if (a === "--folder" || a === "--model") {
      const v = args[++i];
      if (!v) return print(red(`${a} needs a value`)), leave(2);
      if (a === "--folder") where = path.resolve(v);
      else state.model = v;
    } else if (a === "--effort") {
      const v = String(args[++i]).toLowerCase();
      if (!/^(low|medium|max)$/.test(v)) return print(red("--effort needs low, medium or max")), leave(2);
      state.effort = v;
    } else if (a === "--fast") state.effort = "low";
    else if (a === "--auto") state.yes = state.sure = true;
    else if (a === "--yes" || a === "-y") state.yes = state.sure = true;
    else if (a === "--readonly") state.readonly = true;
    else if (a === "-c" || a === "--continue") resume = true;
    else if (/^--/.test(a)) return print(red(`${a} is not an option.`)), print(HELP), leave(2);
    else words.push(a);
  }
  // "nabih ." and "nabih C:\Work": the folder to work in.
  if (words.length === 1 && (words[0] === "." || /^([a-z]:)?[\\/]|^\.\.?[\\/]/i.test(words[0])) && fs.existsSync(words[0]) && fs.statSync(words[0]).isDirectory()) where = path.resolve(words.shift());
  // "nabih gaia", "nabih gaia 5", "nabih gaia again": in a folder of its own.
  const test = words[0] === "gaia" && words.slice(1).every((w) => /^(\d+|again)$/.test(w)) ? words.splice(0).slice(1) : null;
  if (test) (process.env.NABIH_GAIA = "1"), (where = os.homedir());
  if (!fs.existsSync(where) || !fs.statSync(where).isDirectory()) return print(red(`No such folder: ${where}`)), leave(2);
  where = fs.realpathSync(where);

  const low = where.toLowerCase();
  const system = [process.env.SystemRoot, process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.ProgramData].filter(Boolean).some((d) => low === d.toLowerCase() || low.startsWith(`${d.toLowerCase()}\\`)) || (process.platform !== "win32" && /^\/(etc|usr|bin|sbin|lib|boot|sys|proc|dev)(\/|$)/.test(where));
  if (system) state.system = state.readonly = true;
  const wide = where === path.parse(where).root || low === os.homedir().toLowerCase();

  // Windows draws Arabic from left to right: it is put in order here, unless this window does it (or /arabic said otherwise).
  if (out.isTTY && process.env.TERM !== "dumb") {
    if (/^[01]$/.test(process.env.NABIH_ARABIC ?? "")) screen.turn = process.env.NABIH_ARABIC === "1";
    else if (typeof state.arabic === "boolean") screen.turn = state.arabic;
    else if (process.platform === "win32") screen.turn = !(TTY && (await ordersArabic(process.stdin, out)));
  }

  let ask = words.join(" ").trim();
  if (!process.stdin.isTTY && !state.task && !test) {
    let piped = "";
    process.stdin.setEncoding("utf-8");
    for await (const c of process.stdin) if ((piped += c).length > 200000) break;
    piped = piped.trim();
    if (piped) ask = ask ? `${ask}\n\n--- text given with the request ---\n${piped.slice(0, 24000)}` : piped.slice(0, 24000);
    if (!ask) return print(HELP), leave(2);
  }

  if (!ask && !test) {
    top.folder = where;
    if (TTY && COLOR && process.env.TERM !== "dumb") screen.start();
    if (!screen.on) {
      print();
      print(`  ${LOGO[0]}  ${bold(burning("Nabih", 0, 0.6))} ${dim(VERSION)}`);
      print(`  ${LOGO[1]}  ${sand(where)}`);
      print();
    }
  }
  spin.start("Starting");
  await startEngine(where);
  if (state.readonly) await folder("readonly", { on: true });
  await refresh();
  // Ollama can take some seconds to wake up.
  const look = async () => (await call(`/api/health?model=${encodeURIComponent(state.model)}`)).json();
  let health = await look();
  for (let i = 0; i < 20 && !health.ready && !health.ollama && health.ollamaInstalled; i++) {
    spin.text = "Starting Ollama";
    await new Promise((r) => setTimeout(r, 1000));
    health = await look();
  }
  spin.stop();
  const model = health.model || state.model;
  top.model = model;
  screen.top3();
  if (!health.ready) {
    if (state.model && !health.ollama && !/^(claude|openai|xai):/.test(state.model)) print(`  ${red("Ollama is not running.")} ${health.ollamaInstalled ? "Start the Ollama app, then ask again." : `Install it: ${health.ollamaDownload}`} ${dim("Or /model to choose another model.")}`);
    else print(`  ${yellow(model ? `The model ${model} cannot be used now.` : "No model yet.")} ${orange("/key")} to use Claude, ChatGPT or Grok with your API key, ${health.ollama ? `or install one: ${orange("ollama pull <name>")}` : `or a free model on this computer with Ollama: ${health.ollamaDownload}`}\n  ${dim("Tip for local use, with 24 GB of graphics memory: ollama pull qwen3.6:35b-a3b")}`);
  }
  if (test) {
    if (!health.ready) return leave(1);
    const { gaia } = await import("./gaia.mjs"), stop = new AbortController(), listen = () => { keys(true); onKey = (k) => (k === "\x1b" || k === "\x03") && stop.abort(); };
    const hidden = async (t) => { const k = await secret(t); listen(); return k; };
    listen();
    return leave(await gaia(test, { call, print, secret: hidden, spin, model, bold, dim, green, red, orange, stop: stop.signal }).catch((e) => (print(`  ${red("✖")} ${String(e?.message ?? e).replace(/^KEY: /, "")}`), 1)));
  }
  if (system) print(`  ${yellow("This is a folder of Windows: Nabih only looks here, it changes nothing.")}`);
  if (resume) await command("/resume");
  if (health.ollama && (isModelPath(ask ?? "") || /^\/gguf\s+\S/i.test(ask ?? ""))) return leave((await addGguf(ask.replace(/^\/gguf\s+/i, ""))) ? 0 : 1);
  if (ask) {
    const ok = health.ready && (await request(ask));
    return leave(ok ? 0 : 1);
  }
  if (health.ready) print(`  ${dim(`${files.length} file${files.length === 1 ? "" : "s"} here${state.effort === "medium" ? "" : ` · ${state.effort} effort`} · /help`)}`);
  if (health.ready && health.older) await aged(model, health.older);
  if (wide) print(`  ${yellow("This is a very large folder. Better: open the folder of your work, then type nabih there.")}`);
  for (;;) {
    print();
    const line = await readLine(`${orange("›")} `);
    if (line === null) break;
    if (!line) continue;
    try {
      if (isModelPath(line)) await addGguf(process.platform === "win32" ? line : line.replace(/\\(?=\W)/g, ""));
      else if (line.startsWith("/") && !line.includes("\n")) {
        if (!(await command(line))) break;
      } else if (/^(exit|quit)$/i.test(line)) break;
      else await request(line);
    } catch (e) {
      print(`  ${red("✖")} ${engineEnded ? "Nabih's engine stopped." : e?.message ?? e}`);
    }
    if (engineEnded && !(await revive())) return leave(1);
  }
  print(dim("  Bslama!"));
  leave();
}
process.on("exit", () => screen.end());
process.on("SIGINT", () => leave(130));
process.on("SIGTERM", () => leave(143));
process.on("SIGHUP", () => leave(129));
main().catch(async (e) => {
  spin.stop();
  print(`${red("✖ Nabih could not start.")} ${e?.message ?? e}`);
  if (state.window && TTY) await readLine(dim("Press Enter to close. "));
  leave(1);
});
