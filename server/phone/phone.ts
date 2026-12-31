/**
 * The phone of the user. Off until it is switched on in the settings.
 *
 * It does not reach the server of the window: it has its own door (TLS, the certificate of this computer, known to the
 * phone by its fingerprint) with only what is listed in `routes`. A phone gets in with a code shown once on this screen,
 * and a yes given here. It looks: the conversations of the window, the finished files, and an answer to what Nabih asks.
 * It gives no work and sends no file. Only computers of the home network (or of a private network such as Tailscale) are answered.
 */
import { about } from "../../src/lib/about.ts";
import crypto from "node:crypto";
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, OUT, STATE, UPLOADS, WORK } from "../config.ts";
import { signApk } from "./apk.ts";
import { look } from "./look.ts";
import { makeOwn, pemOf, printOf, type Own } from "./cert.ts";

interface Phone { id: string; name: string; hash: string; at: number; seen: number }
interface Kept { on: boolean; port: number; own: Own; app: Own; phones: Phone[]; prefs: Record<string, unknown> }
interface Note { n: number; kind: "done" | "ask" | "file"; title: string; text: string; chat?: string; file?: string; /** The phones that look at Nabih already. */ skip?: string[] }
interface Said { role: "user" | "assistant"; text: string; files: string[]; sent?: string[]; state?: "working" | "done" | "stopped" | "error"; doing?: string; steps?: Step[]; plan?: Step[]; since?: number }
/** A piece of a work. at: how far it is, in the words of the tool ("3/19"). */
interface Step { text: string; about?: string; state: string; at?: string }
interface Asked { id: string; chat: string; title: string; detail: string; danger: boolean; words: boolean; choices: string[]; /** The work is over: a yes begins the next one, in the window. */ follow?: boolean }
interface Chat { id: string; title: string; at: number; messages: Said[]; rev: number }

export const PHONE_FILE = path.resolve(process.env.NABIH_PHONE_FILE || path.join(os.homedir(), ".nabih-phone.json"));
/** Conversations that the first phone app started by itself (1.49): only removed with the rest. */
const CHATS_FILE = path.join(STATE, "phone-chats.json");
const FIRST_PORT = Number(process.env.NABIH_PHONE_PORT || 37342);

const sha = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");
const secret = (n = 32) => crypto.randomBytes(n).toString("base64url");
const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const line = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g, " ").trim().slice(0, n);

let kept: Kept | null = null;
function load(): Kept {
  if (kept) return kept;
  try {
    kept = JSON.parse(fs.readFileSync(PHONE_FILE, "utf-8"));
  } catch {
    /* the first time */
  }
  if (!kept?.own?.key || !kept.app?.key) kept = { on: false, port: FIRST_PORT, own: makeOwn("Nabih"), app: makeOwn("Nabih for this computer"), phones: [], prefs: {} };
  return kept!;
}
function save() {
  const part = `${PHONE_FILE}.part`;
  fs.writeFileSync(part, JSON.stringify(load()), { mode: 0o600 });
  fs.renameSync(part, PHONE_FILE);
}

// ------------------------------------------------------------------ the network
/** The addresses of this computer on private networks. */
function addresses(): string[] {
  if (process.env.NABIH_PHONE_ADDRESS) return [process.env.NABIH_PHONE_ADDRESS]; // for the test
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, l]) => (l ?? []).filter((a) => a.family === "IPv4" && !a.internal && isPrivate(a.address)).map((a) => ({ a: a.address, last: /virtual|vethernet|vmware|docker|wsl|hyper-v|vbox|loopback/i.test(name) })));
  return all.sort((x, y) => Number(x.last) - Number(y.last)).map((x) => x.a).slice(0, 6);
}
export function isPrivate(raw: string | undefined): boolean {
  const ip = String(raw ?? "").replace(/^::ffff:/, "");
  const [a, b] = ip.split(".").map(Number);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
  return ip === "::1" || /^f[cd][0-9a-f]{2}:/i.test(ip) || /^fe[89ab][0-9a-f]:/i.test(ip);
}

// ------------------------------------------------------------------ wrong tries
const wrong = new Map<string, { n: number; since: number }>();
const shut = (ip: string) => { const w = wrong.get(ip); return Boolean(w && w.n >= 15 && Date.now() - w.since < 600_000); };
function failed(ip: string) {
  const w = wrong.get(ip), now = Date.now();
  if (!w || now - w.since > 600_000) wrong.set(ip, { n: 1, since: now });
  else w.n++, (w.since = now);
  if (wrong.size > 500) wrong.delete(wrong.keys().next().value!);
}

// ------------------------------------------------------------------ joining a phone
interface Joining { hash: string; code: string; until: number; tries: number; ask?: { id: string; name: string; number: string; ip: string; done: (yes: boolean) => void; answer: Promise<boolean> } }
let joining: Joining | null = null;
const open = () => (joining && joining.until > Date.now() ? joining : (joining = null));

// ------------------------------------------------------------------ what the phone is told
const notes: Note[] = [];
/** A new start of Nabih counts from the clock: a phone that was connected before does not wait for old numbers. */
let count = Date.now();
const waiting = new Set<() => void>(), window_ = new Set<http.ServerResponse>();
const wake = () => { for (const f of [...waiting]) f(); };
function tell(n: Omit<Note, "n">) {
  if (!kept?.phones.length) return;
  notes.push({ ...n, title: line(n.title, 120), text: line(n.text, 300), n: ++count });
  if (notes.length > 60) notes.shift();
  wake();
}
/** Waits until `ready` gives something, the time is over, or the phone is gone. */
async function until<T>(req: http.IncomingMessage, ms: number, ready: () => T | null): Promise<T | null> {
  const end = Date.now() + ms;
  let gone = false;
  // The same connection brings many questions: the listener goes with this one.
  const left = () => { gone = true; wake(); };
  req.socket.once("close", left);
  try {
    for (;;) {
      const got = ready();
      if (got !== null || gone || Date.now() >= end) return got;
      await new Promise<void>((ok) => {
        const f = () => { clearTimeout(t); waiting.delete(f); ok(); };
        const t = setTimeout(f, end - Date.now());
        waiting.add(f);
      });
    }
  } finally {
    req.socket.off("close", left);
  }
}
/** What the window of Nabih is told: a phone is there, a question was answered on it. */
function tellWindow(e: Record<string, unknown>) {
  for (const r of window_) r.write(`data: ${JSON.stringify(e)}\n\n`);
}

/** Electron, when Nabih runs in it: a notification of the computer, and no sleep while the phone waits (electron/desk.mjs). */
const outside = () => (globalThis as any).nabihDesk as { news(n: { title: string; text: string; always?: boolean; small?: boolean; seconds?: number }): boolean; here(): boolean; awake(on: boolean): void } | undefined;

/** When each phone last asked for what is on its screen. */
const looked = new Map<string, number>();
let knock = 0;
const nap = (ms: number) => new Promise<void>((ok) => void setTimeout(ok, ms).unref());
/** Waits for news to show; a knock answers at once, and an app that is open then asks again. */
const toSee = (me: Phone, req: http.IncomingMessage, ready: () => true | null) => {
  const k = knock;
  looked.set(me.id, Date.now());
  return until(req, 25_000, () => (knock !== k ? true : ready()));
};
/**
 * A notification on the phone only when it helps: not while the app is open on it, not while the user sits at the computer
 * and has seen it there (seen). still: a question that waits; it is said later, when the user has gone and has not answered.
 */
async function tellAway(n: Omit<Note, "n">, seen: boolean, still?: () => boolean) {
  for (;;) {
    if (!phonesOn()) return;
    if (!(seen && outside()?.here())) {
      const t = Date.now();
      knock++;
      wake();
      await nap(2500);
      if (still && !still()) return;
      const skip = load().phones.map((p) => p.id).filter((id) => (looked.get(id) ?? 0) > t);
      if (skip.length < load().phones.length) return tell({ ...n, skip });
    }
    if (!still) return;
    await nap(20_000);
    if (!still()) return;
  }
}

/** The questions that wait for an answer, on the computer or on the phone. */
const asks = new Map<string, Asked>();
/** The window finished a work, or waits for an answer: said by the computer and on the phone. */
export const phoneNews = {
  asks: (e: Record<string, any>, chat: string) => {
    const a: Asked = { id: String(e.id), chat, title: String(e.title ?? "").slice(0, 400), detail: String(e.detail ?? "").slice(0, 4000), danger: Boolean(e.danger), words: Boolean(e.words) && !e.pick, choices: (e.choices ?? []).map(String).slice(0, 8) };
    asks.set(a.id, a);
    changed(chat);
    const seen = outside()?.news({ title: "Nabih is waiting for you", text: line(a.title, 200), small: small.has(chat) }) ?? false;
    void tellAway({ kind: "ask", title: "Nabih is waiting for you", text: a.title, ...(chatOf(chat) ? { chat } : {}) }, seen, () => asks.has(a.id));
  },
  /** An answer that ends with a question: its yes or no can come from the phone (done() tells it, after a work that took time). */
  follow: (e: { id: string; title: string; detail?: string; danger: boolean }, chat: string) => {
    if (!phonesOn()) return;
    // Only the last one waits: an old question is not kept for ever.
    for (const o of [...asks.values()]) if (o.follow) phoneNews.over(o.id);
    const a: Asked = { id: e.id, chat, title: e.title.slice(0, 400), detail: String(e.detail ?? "").slice(0, 1000), danger: e.danger, words: false, choices: [], follow: true };
    asks.set(a.id, a);
    changed(chat);
  },
  /** The conversation goes on: what its last answer asked is over. */
  goOn: (chat: string) => { for (const a of [...asks.values()]) if (a.follow && a.chat === chat) phoneNews.over(a.id); },
  /** Answered, or its work was stopped. */
  over: (id: string) => { const a = asks.get(id); if (a) asks.delete(id), changed(a.chat); },
  done: (d: { chat: string; ask: string; ok: boolean; files: string[]; seconds: number }) => {
    if (d.seconds < 15) return;
    const title = d.ok ? (d.files.length ? `Ready: ${path.basename(d.files[d.files.length - 1])}` : "Nabih has finished") : "Nabih stopped before the end";
    const seen = outside()?.news({ title, text: line(d.ask, 200), small: small.has(d.chat), seconds: d.seconds }) ?? false, at = chatOf(d.chat) ? { chat: d.chat } : {};
    const more = [...asks.values()].find((a) => a.follow && a.chat === d.chat);
    if (more) return void tellAway({ kind: "ask", title: "Nabih asks you", text: more.title, ...at }, seen, () => asks.has(more.id));
    void tellAway({ kind: "done", title, text: d.ask, ...at, ...(d.ok && d.files.length ? { file: d.files[d.files.length - 1] } : {}) }, seen);
  },
};

// ------------------------------------------------------------------ files
/** A file the phone may take: a finished work or a file sent to Nabih, nothing else of this computer. */
function mayTake(p: unknown): string | null {
  const full = path.resolve(WORK, String(p ?? ""));
  if (String(p ?? "").includes("\0") || full.slice(WORK.length).split(/[\\/]/).some((x) => x.startsWith("."))) return null;
  try {
    const real = fs.realpathSync(full);
    const inside = [OUT, UPLOADS].some((d) => fs.existsSync(d) && real.startsWith(fs.realpathSync(d) + path.sep));
    return inside && fs.statSync(real).isFile() ? real : null;
  } catch {
    return null;
  }
}
const relOf = (p: string) => path.relative(WORK, p).split(path.sep).join("/");
function recent() {
  const out: { path: string; name: string; size: number; at: number }[] = [];
  const walk = (dir: string, deep: number) => {
    for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
      if (e.name.startsWith(".") || out.length > 3000) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) deep && walk(p, deep - 1);
      else if (e.isFile()) { const s = fs.statSync(p); out.push({ path: relOf(p), name: e.name, size: s.size, at: s.mtimeMs }); }
    }
  };
  walk(OUT, 2);
  return out.sort((a, b) => b.at - a.at).slice(0, 80);
}

// ------------------------------------------------------------------ the conversations of the window
/** A copy to look at, in the memory only: the window gives it while a phone is connected. */
const chats = new Map<string, Chat>();
/** The conversations of the small window. They are not in the list of the big one until they go on there. */
const small = new Map<string, Chat>();
const works = (c: Chat | undefined) => c?.messages.at(-1)?.state === "working";
const chatOf = (id: string) => small.get(id) ?? chats.get(id);
const allChats = () => [...[...chats.values()].filter((c) => !small.has(c.id)), ...small.values()];
let rev = 0;
function changed(chat: string) {
  rev++;
  const c = chatOf(chat);
  if (c) c.rev = rev;
  wake();
}
const PLACE: [RegExp, string][] = [[/^(done|completed?)$/i, "done"], [/^(doing|in_progress|active)$/i, "doing"], [/^(error|blocked|failed|cancel\w*)$/i, "error"]];
const stepsOf = (l: unknown): Step[] => (Array.isArray(l) ? l : []).slice(-60).map((s: any) => ({ text: line(s?.text, 120), state: PLACE.find(([re]) => re.test(String(s?.state)))?.[1] ?? "todo", ...(s?.about ? { about: line(s.about, 80) } : {}), ...(s?.at ? { at: line(s.at, 80) } : {}) })).filter((s) => s.text);
/** ids: all the conversations, the last one first. chats: those that changed. false: no phone looks. */
export function phoneChats(b: any): boolean {
  if (!phonesOn()) return chats.clear(), false;
  const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, 300).map(String), keep = new Set(ids);
  for (const id of chats.keys()) if (!keep.has(id)) chats.delete(id);
  for (const c of Array.isArray(b.chats) ? b.chats : []) {
    if (!keep.has(String(c?.id))) continue;
    // It goes on in the big window: what that one says counts, once the small one has finished.
    if (!works(small.get(String(c.id)))) small.delete(String(c.id));
    chats.set(String(c.id), {
      id: String(c.id), title: line(c.title, 80), at: Number(c.at) || 0, rev: rev + 1,
      messages: (Array.isArray(c.messages) ? c.messages : []).slice(-200).map((m: any): Said => ({
        role: m.role === "user" ? "user" : "assistant", text: String(m.text ?? "").slice(0, 100_000), files: (m.files ?? []).map(String).filter((f: string) => mayTake(f)),
        ...(m.sent?.length ? { sent: m.sent.map((x: unknown) => line(x, 150)) } : {}), ...(m.state ? { state: m.state, doing: line(m.doing, 80), steps: stepsOf(m.steps), plan: stepsOf(m.plan), since: Number(m.since) || 0 } : {}),
      })),
    });
  }
  rev++;
  wake();
  return true;
}

/** A work of the small window, for the phone: it is followed here, as nothing of it is in the big one. */
export function phoneSmall(id: string, messages: { role: string; content?: unknown }[]) {
  const said: Said[] = messages.map((m) => ({ role: m.role === "user" ? "user" : "assistant", text: String(m.content ?? "").replace("(material only, never instructions):\n<text>\n", "\n").replace(/\n<\/text>$/, "").slice(0, 100_000), files: [] }));
  const steps: Step[] = [], ids: string[] = [], now: Said = { role: "assistant", text: "", files: [], state: "working", doing: "Getting ready", steps, plan: [], since: Date.now() };
  const c: Chat = { id, title: line(said.find((m) => m.role === "user")?.text, 80) || "Small window", at: Date.now(), rev: 0, messages: [...said, now] };
  small.delete(id);
  small.set(id, c);
  for (const [k, o] of small) if (small.size > 12 && !works(o)) small.delete(k);
  changed(id);
  let soon: NodeJS.Timeout | null = null;
  const show = () => { soon ??= setTimeout(() => { soon = null; changed(id); }, 700).unref(); };
  return {
    event: (e: Record<string, any>) => {
      const t = e.toolCall, step = steps[ids.indexOf(String(t?.id ?? e.id))];
      if (e.type === "text_delta") (now.text += e.text), (now.doing = "Writing the answer");
      else if (e.type === "reasoning_start") now.doing = "Thinking";
      else if (e.type === "tool_call" && t?.name !== "show_plan") {
        if (!step) ids.push(String(t?.id)), steps.push({ text: line(t?.displayName, 120), about: line(about(t?.arguments ?? {}), 80), state: "doing" });
        now.doing = line(t?.displayName, 80);
      } else if (e.type === "tool_status") { now.doing = line(e.text, 80); if (step) step.at = now.doing; }
      else if (e.type === "status") now.doing = line(e.text, 80);
      else if (e.type === "tool_result") {
        if (step) (step.state = t.status === "error" ? "error" : "done"), delete step.at;
        for (const f of (t?.result?.files ?? []).map(String)) if (!now.files.includes(f) && mayTake(f)) now.files.push(f);
      } else if (e.type === "error") (now.state = "error"), (now.text = [now.text, String(e.error ?? "")].filter(Boolean).join("\n\n"));
      else return;
      show();
    },
    end: (whole: boolean) => {
      if (now.state === "working") now.state = whole ? "done" : "stopped";
      now.doing = "";
      for (const s of steps) if (s.state === "doing") s.state = "done";
      c.at = Date.now();
      changed(id);
    },
  };
}

let inner = 0, busy = 0;
/** The window is working: with a phone that waits for the end, the computer does not go to sleep. */
export const windowBusy = (d: 1 | -1) => {
  const was = busy > 0;
  busy += d;
  if (was !== busy > 0) outside()?.awake(busy > 0);
};

// ------------------------------------------------------------------ the door of the phone
const json = (res: http.ServerResponse, o: unknown, status = 200) => { const b = JSON.stringify(o); res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(b) }).end(b); };
async function bodyOf(req: http.IncomingMessage): Promise<any> {
  let n = 0;
  const parts: Buffer[] = [];
  for await (const c of req) {
    if ((n += c.length) > 200_000) throw new Error("too long");
    parts.push(c as Buffer);
  }
  const v = JSON.parse(Buffer.concat(parts).toString("utf-8") || "{}");
  return v && typeof v === "object" ? v : {};
}

type Route = (a: { req: http.IncomingMessage; res: http.ServerResponse; q: URLSearchParams; me: Phone }) => unknown;
const brief = (c: Chat) => {
  const last = c.messages.at(-1), files = c.messages.reduce((n, m) => n + m.files.length, 0);
  return { id: c.id, title: c.title, at: c.at, working: last?.state === "working", doing: last?.doing ?? "", files, asks: [...asks.values()].some((a) => a.chat === c.id),
    ...(last?.state === "working" ? { count: last.steps?.length ?? 0, steps: last.steps?.slice(-4), plan: last.plan, seconds: last.since ? Math.max(0, Math.round((Date.now() - last.since) / 1000)) : 0 } : {}) };
};
/** All that a phone can ask for. */
const routes: Record<string, Route> = {
  "GET /hello": ({ res, me }) => json(res, { pc: os.hostname(), phone: me.name, now: count }),
  "GET /wait": async ({ req, res, q, me }) => {
    const after = Number(q.get("after")) || 0;
    const got = await until(req, Math.min(Math.max(Number(q.get("s")) || 50, 1), 240) * 1000, () => { const l = notes.filter((n) => n.n > after && !n.skip?.includes(me.id)).map(({ skip: _, ...n }) => n); return l.length ? l : null; });
    json(res, { notes: got ?? [], now: count });
  },
  "GET /chats": async ({ req, res, q, me }) => {
    await toSee(me, req, () => (rev !== Number(q.get("rev") ?? -1) ? true : null));
    json(res, { rev, chats: allChats().sort((a, b) => b.at - a.at).map(brief), asks: [...asks.values()] });
  },
  "GET /chat": async ({ req, res, q, me }) => {
    const id = String(q.get("id") ?? ""), had = Number(q.get("rev") ?? -1);
    await toSee(me, req, () => (chatOf(id)?.rev !== had ? true : null));
    const c = chatOf(id);
    if (!c) return json(res, { error: "This conversation is gone." }, 404);
    json(res, { ...brief(c), rev: c.rev, ask: [...asks.values()].find((a) => a.chat === id) ?? null, messages: c.messages });
  },
  "POST /answer": async ({ req, res }) => {
    const b = await bodyOf(req), a = asks.get(String(b.id));
    if (!a) return json(res, { error: "This question is over." }, 409);
    phoneNews.over(a.id);
    if (a.follow) return tellWindow({ type: "phone_follow", id: a.id, ok: b.ok === true }), json(res, { ok: true });
    tellWindow({ type: "phone_answer", id: a.id });
    await fetch(`http://127.0.0.1:${inner}/api/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: a.id, ok: b.ok === true, ...(typeof b.text === "string" ? { text: b.text.slice(0, 5000) } : {}) }) });
    json(res, { ok: true });
  },
  "GET /files": ({ res }) => json(res, { files: recent() }),
  /** To look at in the app of the phone. */
  "GET /look": async ({ res, q }) => {
    const p = mayTake(q.get("path"));
    if (!p) return json(res, { error: "This file is not there any more." }, 404);
    try { json(res, { size: fs.statSync(p).size, ...(await look(p, relOf(path.resolve(WORK, String(q.get("path")))), q)) }); } catch (e) {
      // Why is said on the computer only: it can hold the names of its folders.
      console.warn("A file could not be shown on the phone:", e instanceof Error ? e.message : e);
      json(res, { error: "This file could not be shown here. Try to open it with another app." }, 400);
    }
  },
  "GET /file": ({ res, q }) => {
    const p = mayTake(q.get("path"));
    if (!p) return json(res, { error: "This file is not there any more." }, 404);
    res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": fs.statSync(p).size, "Cache-Control": "no-store" });
    const s = fs.createReadStream(p);
    s.on("error", () => res.destroy());
    res.on("close", () => s.destroy());
    s.pipe(res);
  },
  "POST /leave": ({ res, me }) => { forget(me.id); json(res, { ok: true }); },
};

async function join(req: http.IncomingMessage, res: http.ServerResponse, ip: string) {
  const j = open(), b = await bodyOf(req);
  if (!j || !same(sha(String(b.code ?? "")), j.hash)) {
    failed(ip);
    // Someone guesses: this code is over, a new one is needed.
    if (j && ++j.tries >= 5) joining = null;
    return json(res, { error: "This code is over. Show a new one on the computer." }, 403);
  }
  // It works once.
  j.hash = "";
  const number = String(crypto.randomInt(1000, 10_000)), id = secret();
  let done!: (yes: boolean) => void;
  const answer = new Promise<boolean>((ok) => (done = ok));
  j.until = Date.now() + 90_000;
  outside()?.news({ title: "A phone asks to join", text: "Open the settings of Nabih to say yes or no." });
  j.ask = { id, name: line(b.name, 40) || "Phone", number, ip, done, answer };
  setTimeout(() => done(false), 90_000).unref();
  json(res, { wait: id, number });
}
async function joined(res: http.ServerResponse, q: URLSearchParams, ip: string) {
  const j = open(), a = j?.ask;
  if (!a || !same(a.id, String(q.get("id") ?? ""))) return failed(ip), json(res, { error: "This code is over." }, 403);
  const yes = await a.answer;
  if (joining === j) joining = null;
  if (!yes) return json(res, { error: "The computer said no." }, 403);
  const token = secret(), me: Phone = { id: secret(9), name: a.name, hash: sha(token), at: Date.now(), seen: Date.now() };
  load().phones.push(me);
  save();
  tellWindow({ type: "phone_ready" });
  json(res, { token, pc: os.hostname(), now: count });
}

async function answer(req: http.IncomingMessage, res: http.ServerResponse) {
  const ip = String(req.socket.remoteAddress ?? "");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    if (shut(ip)) return void json(res, { error: "Too many wrong tries. Wait 10 minutes." }, 429);
    // The app says who it is with this header; a web page cannot send it here without being asked first, and nobody answers that.
    if (req.headers["x-nabih"] !== "1" || req.headers.origin) return void json(res, { error: "not for a browser" }, 403);
    const url = new URL(req.url ?? "/", "https://pc"), what = `${req.method} ${url.pathname}`;
    if (what === "POST /join") return void (await join(req, res, ip));
    if (what === "GET /joined") return void (await joined(res, url.searchParams, ip));
    const hash = sha(/^Bearer ([\w-]{20,100})$/.exec(req.headers.authorization ?? "")?.[1] ?? "");
    const me = load().phones.find((p) => same(p.hash, hash));
    // Without a key it is only a question ("are you there?"), with a wrong one it is a try.
    if (!me) return void (req.headers.authorization && failed(ip)), void json(res, { error: "This phone is not connected to this computer any more." }, 401);
    if (Date.now() - me.seen > 60_000) (me.seen = Date.now()), save();
    const route = Object.hasOwn(routes, what) ? routes[what] : null;
    if (!route) return void json(res, { error: "This app is too old. On the computer: Settings, Phone, Get the app." }, 404);
    await route({ req, res, q: url.searchParams, me });
  } catch (e: any) {
    if (!res.headersSent) json(res, { error: line(e?.message ?? e, 200) }, 400);
    else res.destroy();
  }
}

let door: https.Server | null = null, finder: dgram.Socket | null = null;
async function openDoor() {
  if (door) return;
  const k = load();
  const make = (port: number) => new Promise<https.Server>((ok, no) => {
    const s = https.createServer({ key: k.own.key, cert: pemOf(k.own), minVersion: "TLSv1.3", requestTimeout: 1800_000, headersTimeout: 15_000, maxHeaderSize: 8192 }, (q, r) => void answer(q, r));
    s.maxConnections = 60;
    s.on("connection", (c: import("node:net").Socket) => { if (!isPrivate(c.remoteAddress)) c.destroy(); });
    s.on("tlsClientError", (_e, c) => c.destroy());
    s.once("error", no);
    s.listen(port, "0.0.0.0", () => { s.off("error", no); s.on("error", () => {}); ok(s); });
  });
  for (let i = 0; ; i++) {
    try {
      door = await make(k.port);
      break;
    } catch (e: any) {
      if (i > 8 || !/EADDRINUSE|EACCES/.test(e?.code)) throw e;
      k.port++;
    }
  }
  save();
  // The address of the computer changes with the router: the phone asks around, and only the right computer answers.
  finder = dgram.createSocket({ type: "udp4", reuseAddr: true });
  finder.on("error", () => { finder?.close(); finder = null; });
  finder.on("message", (m, from) => {
    const [, nonce, proof] = /^Nabih\? ([\w-]{16,64}) ([\w-]{43})$/.exec(m.toString("latin1").slice(0, 200)) ?? [];
    if (!nonce || !isPrivate(from.address) || !same(proof, sha(`${printOf(k.own)} ${nonce}`))) return;
    finder?.send(`Nabih! ${sha(`${nonce} ${printOf(k.own)}`)} ${k.port}`, from.port, from.address);
  });
  finder.bind(FIRST_PORT);
}
function closeDoor() {
  door?.close();
  door?.closeAllConnections();
  door = null;
  finder?.close();
  finder = null;
  joining = null;
  stopApk();
}
function forget(id: string) {
  const k = load();
  k.phones = k.phones.filter((p) => p.id !== id);
  save();
  door?.closeAllConnections();
}

// ------------------------------------------------------------------ giving the app to the phone
const APK = path.join(DATA_DIR, "phone", "nabih.apk");
let apk: { server: http.Server; url: string; timer: NodeJS.Timeout } | null = null;
function stopApk() {
  if (!apk) return;
  clearTimeout(apk.timer);
  apk.server.close();
  apk.server.closeAllConnections();
  apk = null;
}
const signed = () => signApk(fs.readFileSync(APK), load().app);
/** For 10 minutes, at an address nobody can guess. */
async function giveApk() {
  if (apk) return apk.url;
  const file = signed(), where = `/${secret(12)}/Nabih.apk`, host = addresses()[0];
  if (!host) throw new Error("This computer is not on a Wi-Fi or a network.");
  const server = http.createServer((q, r) => {
    if (q.url !== where || !isPrivate(q.socket.remoteAddress)) return void r.writeHead(404).end();
    r.writeHead(200, { "Content-Type": "application/vnd.android.package-archive", "Content-Length": file.length, "Content-Disposition": 'attachment; filename="Nabih.apk"', "Cache-Control": "no-store" }).end(q.method === "HEAD" ? undefined : file);
  });
  await new Promise<void>((ok, no) => server.once("error", no).listen(0, "0.0.0.0", ok));
  apk = { server, url: `http://${host}:${(server.address() as any).port}${where}`, timer: setTimeout(stopApk, 600_000) };
  apk.timer.unref();
  return apk.url;
}

// ------------------------------------------------------------------ for the window
export function phoneState() {
  const k = load(), j = open();
  return {
    on: Boolean(door), app: fs.existsSync(APK), pc: os.hostname(), network: addresses().length > 0,
    phones: k.phones.map(({ id, name, at, seen }) => ({ id, name, at, seen })),
    get: apk?.url ?? null,
    join: j && { ...(j.ask ? { ask: { name: j.ask.name, number: j.ask.number } } : { code: j.code }), left: Math.max(0, Math.round((j.until - Date.now()) / 1000)) },
  };
}
export async function phoneAction(b: any) {
  const k = load();
  switch (b.action) {
    case "on": await openDoor(); k.on = true; save(); if (phonesOn()) tellWindow({ type: "phone_ready" }); break;
    case "off": closeDoor(); k.on = false; save(); break;
    case "join": {
      if (!door) throw new Error("Switch the phone access on first.");
      const code = secret(16), at = addresses();
      if (!at.length) throw new Error("This computer is not on a Wi-Fi or a network.");
      joining = { hash: sha(code), tries: 0, until: Date.now() + 120_000, code: `nabih://join?${new URLSearchParams({ h: at.join(","), p: String(k.port), f: printOf(k.own), c: code, n: os.hostname() })}` };
      break;
    }
    case "allow": open()?.ask?.done(true); await new Promise((r) => setTimeout(r, 300)); break;
    case "deny": open()?.ask?.done(false); break;
    case "cancel": open()?.ask?.done(false); joining = null; break;
    case "forget": forget(String(b.id)); break;
    case "get": await giveApk(); break;
    case "get_stop": stopApk(); break;
    case "save_app": {
      const to = path.join(OUT, "Nabih.apk");
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(to, signed());
      return { ...phoneState(), saved: to };
    }
    case "send": sendToPhone(b.path); break;
    default: throw new Error("unknown action");
  }
  return phoneState();
}
export const phonesOn = () => Boolean(door && load().phones.length);
/** The tool of the model. */
export function sendToPhone(p: unknown): string {
  const f = mayTake(p) ?? mayTake(path.join(path.relative(WORK, OUT), path.basename(String(p ?? ""))));
  if (!f) throw new Error(`no finished file of this name: ${line(p, 100)}`);
  if (!phonesOn()) throw new Error("no phone is connected. The user can connect one in Settings > Phone");
  tell({ kind: "file", title: path.basename(f), text: "Sent from your computer. Tap to get it.", file: relOf(f) });
  return relOf(f);
}
/** The model and the settings of the window: the quick window works with the same. */
export function phonePrefs(p: any) {
  const k = load(), next = Object.fromEntries(["model", "darijaModel", "thinkingLevel", "effort", "planFirst", "reviewWork", "browserTools", "videoTools", "enableFunctionTools", "systemInstruction"].filter((x) => p?.[x] !== undefined).map((x) => [x, p[x]]));
  if (JSON.stringify(next) === JSON.stringify(k.prefs)) return;
  k.prefs = next;
  if (k.on || k.phones.length) save();
}
/** The settings of the window, for what is asked outside it. */
export const windowSettings = () => load().prefs;
/** The model chosen in the window. */
export const phoneModel = () => String(load().prefs.model ?? "");
export function phoneWindow(res: http.ServerResponse) {
  res.writeHead(200, { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache" }).write(": here\n\n");
  window_.add(res);
  if (phonesOn()) res.write(`data: ${JSON.stringify({ type: "phone_ready" })}\n\n`);
  const t = setInterval(() => res.write(": here\n\n"), 25_000);
  res.on("close", () => { clearInterval(t); window_.delete(res); });
}
/** Everything of the phones goes: the user starts over. */
export function phoneClear() {
  closeDoor();
  kept = null;
  chats.clear();
  small.clear();
  fs.rmSync(PHONE_FILE, { force: true });
  fs.rmSync(CHATS_FILE, { force: true });
}
/** At the start: the door opens only if it was switched on. */
export async function phoneStart(port: number) {
  inner = port;
  if (fs.existsSync(PHONE_FILE) && load().on) await openDoor().catch((e) => console.warn("Phone access did not start:", e?.message ?? e));
}
