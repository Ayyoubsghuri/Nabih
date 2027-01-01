/**
 * The helper in Chrome and Edge (data/browser, an extension the user adds once): it sees the page itself. Through the window alone only a part
 * of a page is read, and nothing that loads while scrolling. It speaks with this server on this computer only; both sides prove that they
 * know the key that Nabih wrote in the folder of the extension, so no page and no other program takes the place of one of them.
 */
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import type { Server } from "node:http";
import os from "node:os";
import path from "node:path";
import { type WebSocket, WebSocketServer } from "ws";
import { DATA_DIR } from "./config.ts";
import type { El, Pc, Win } from "./windows.ts";

const FROM = path.join(DATA_DIR, "browser");
/** Where the user loads it from: the same place for the window and for cmd, and it stays there when Nabih is updated. */
export const HELPER_DIR = process.env.NABIH_HELPER_DIR || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"), "Nabih", "browser-helper");
const CONFIG = path.join(HELPER_DIR, "config.json");
export const BROWSERS = /^(chrome|msedge|brave|vivaldi|opera|chromium)$/i;
interface Host { port: number; key: string; pid: number }
interface Line { ws: WebSocket; browser: string; waits: Map<number, { ok: (v: any) => void; no: (e: Error) => void }> }
const lines = new Set<Line>();
let count = 0, here: Host | null = null;

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e?.code === "EPERM"; } };
const hosts = (): Host[] => { try { return (JSON.parse(fs.readFileSync(CONFIG, "utf-8")).hosts ?? []).filter((h: Host) => h.pid !== process.pid && alive(h.pid)); } catch { return []; } };
function write(l: Host[]) {
  const { version } = JSON.parse(fs.readFileSync(path.join(HELPER_DIR, "manifest.json"), "utf-8")), part = `${CONFIG}.${process.pid}`;
  fs.writeFileSync(part, JSON.stringify({ version, hosts: l }), { mode: 0o600 });
  fs.renameSync(part, CONFIG);
}
/** Puts the extension in its folder, or a newer one over it, and says there where this server listens. */
export function prepareHelper(): string {
  fs.mkdirSync(HELPER_DIR, { recursive: true });
  for (const f of fs.readdirSync(FROM)) {
    const a = fs.readFileSync(path.join(FROM, f)), to = path.join(HELPER_DIR, f);
    if (!fs.existsSync(to) || !a.equals(fs.readFileSync(to))) fs.writeFileSync(to, a);
  }
  if (here) write([...hosts(), here]);
  return HELPER_DIR;
}
/** The browser that has the helper: the one on the line now, else the last one that was (it may be closed). Pages are opened there. */
const LAST = path.join(path.dirname(HELPER_DIR), "browser-helper.json");
export function helperBrowser(): "Chrome" | "Edge" | null {
  const now = [...lines].at(-1)?.browser;
  if (now) return now === "Edge" ? "Edge" : "Chrome";
  try {
    // Not seen for a month: it was taken away.
    if (!fs.existsSync(CONFIG) || Date.now() - fs.statSync(LAST).mtimeMs > 30 * 86_400_000) return null;
    const { browser } = JSON.parse(fs.readFileSync(LAST, "utf-8"));
    return browser === "Edge" || browser === "Chrome" ? browser : null;
  } catch { return null; }
}
export const helperState = () => ({ connected: [...new Set([...lines].map((l) => l.browser))], folder: HELPER_DIR, added: fs.existsSync(CONFIG) });

const proof = (key: string, text: string) => createHmac("sha256", key).update(text).digest("hex");
const same = (a: unknown, b: string) => typeof a === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
/** The line for the extension, on the server of Nabih. */
export function listenHelper(server: Server, port: number) {
  here = { port, key: randomBytes(32).toString("hex"), pid: process.pid };
  const key = here.key, wss = new WebSocketServer({ noServer: true, maxPayload: 30_000_000 });
  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/browser-helper") return; // the line of another part (Vite)
    // A page of the web cannot say that it is an extension.
    if (!/^chrome-extension:\/\/[a-p]{32}$/.test(req.headers.origin ?? "") || !/^127\.0\.0\.1(:\d+)?$/.test(req.headers.host ?? "")) return void socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      const mine = randomUUID();
      let line: Line | null = null, ping: NodeJS.Timeout | undefined;
      const late = setTimeout(() => line || ws.close(), 5000);
      late.unref();
      ws.on("error", () => ws.terminate());
      ws.on("close", () => { clearInterval(ping); clearTimeout(late); if (line) lines.delete(line), line.waits.forEach((w) => w.no(new Error("the browser was closed"))); });
      ws.on("message", (d) => {
        let m: any;
        try { m = JSON.parse(String(d)); } catch { return ws.close(); }
        if (line) {
          const w = line.waits.get(m.id);
          if (w) line.waits.delete(m.id), m.ok ? w.ok(m.result) : w.no(new Error(String(m.why)));
        } else if (typeof m.hello === "string" && m.hello.length < 100) ws.send(JSON.stringify({ hello: mine, proof: proof(key, `server ${m.hello}`) }));
        else if (same(m.proof, proof(key, `browser ${mine}`))) {
          lines.add((line = { ws, browser: m.browser === "Edge" ? "Edge" : "Chrome", waits: new Map() }));
          try { fs.writeFileSync(LAST, JSON.stringify({ browser: m.browser === "Edge" ? "Edge" : "Chrome" })); } catch { /* only the line of now counts then */ }
          // The browser puts an extension to sleep when nothing comes for half a minute.
          ping = setInterval(() => ws.send('{"ping":1}'), 20_000);
          ping.unref();
        } else ws.close();
      });
    });
  });
  try { if (fs.existsSync(CONFIG)) prepareHelper(); } catch (e: any) { console.error("browser helper:", e?.message ?? e); }
  process.once("exit", () => { try { if (fs.existsSync(CONFIG)) write(hosts()); } catch { /* the next start tidies it */ } });
}
function ask(line: Line, what: object, signal?: AbortSignal, ms = 45_000): Promise<any> {
  return new Promise((ok, no) => {
    const id = ++count, end = (f: () => void) => { clearTimeout(t); signal?.removeEventListener("abort", stop); line.waits.delete(id); f(); };
    const stop = () => end(() => no(new Error("stopped by the user"))), t = setTimeout(() => end(() => no(new Error("the browser does not answer"))), ms);
    if (signal?.aborted) return stop();
    signal?.addEventListener("abort", stop, { once: true });
    line.waits.set(id, { ok: (v) => end(() => ok(v)), no: (e) => end(() => no(e)) });
    line.ws.send(JSON.stringify({ ...what, id }));
  });
}
/** Pages that draw everything themselves (a sheet, a document on the web): the window is used there, as before. Others no extension may read. */
const NOT_THESE = /^(?!https?:|file:)|^https:\/\/(docs\.google\.com\/(spreadsheets|document|presentation)|[\w.-]*(officeapps\.live|sharepoint)\.com|chromewebstore\.google\.com|chrome\.google\.com\/webstore|microsoftedge\.microsoft\.com\/addons)/i;
export interface Page { line: Line; tab: number; window: number; url: string; /** It went to a tab of another window: the hands of Windows would take the wrong one. */ far?: boolean }
/** The page that is open in this window, when a helper is there for it. */
export async function pageOf(win: Win, signal?: AbortSignal): Promise<Page | null> {
  if (!lines.size || !BROWSERS.test(win.program)) return null;
  for (const line of lines) {
    if (/edge/i.test(win.program) !== (line.browser === "Edge")) continue;
    const t = await ask(line, { do: "tab", title: win.title }, signal, 4000).catch(() => null);
    if (t) return NOT_THESE.test(t.url) ? null : { line, tab: t.tab, window: t.window, url: t.url };
  }
  return null;
}

const mineToo = (id: unknown) => /^(web|tab):/.test(String(id ?? ""));
/** The steps in this window: those for the page by the helper, the others (keys, a picture, the mouse itself) by the hands of Windows. */
export async function inPage(page: Page, win: Win, steps: Array<Record<string, any>>, pc: Pc, signal?: AbortSignal): Promise<Awaited<ReturnType<Pc>>> {
  const done: Awaited<ReturnType<Pc>> = [], { line } = page;
  /** By Windows: a click may have opened something that is not the page (to choose a file). */
  let outside = false;
  const byWindows = async (s: Record<string, any>) => page.far ? { do: s.do, ok: false, why: "the other tab is in another window of the browser: call again with that window" } : (await pc({ window: win.id, program: win.program, steps: [s] }, signal))[0] ?? { do: s.do, ok: false, why: "Windows did not answer" };
  for (const s of steps) {
    let r: (typeof done)[number];
    try {
      if (/^(back|forward|reload)$/.test(s.do)) {
        const p = await ask(line, { do: "go", to: s.do, tab: page.tab }, signal);
        r = { do: s.do, ok: true, still: s.do !== "reload" && !p.went };
      } else if (s.do === "tab" || s.do === "close_tab") {
        const p = await ask(line, { do: s.do === "tab" ? "switch" : "shut", to: s.to, tab: page.tab, window: page.window }, signal);
        if (s.do === "tab") (page.far ||= p.window !== page.window), (page.tab = p.tab), (page.window = p.window);
        r = { do: s.do, ok: true, value: String(p.title ?? "") };
      } else if (s.do === "media") {
        const p = await ask(line, { do: "media", tab: page.tab, action: s.action, value: s.value }, signal);
        r = { do: "media", ok: !p.why, why: p.why, value: `${p.title ? `"${p.title}" (another tab): ` : ""}${p.state ?? ""}` };
      } else if (s.do === "fill") {
        const all = s.fields as Array<{ id?: string; name: string; text: string }>, ids: Array<{ el: string; text: string; name: string }> = [], no: string[] = [];
        for (const f of all) {
          if (f.id) { ids.push({ el: f.id, text: f.text, name: f.name }); continue; }
          const p = await ask(line, { do: "one", tab: page.tab, name: f.name, field: true, ms: ids.length ? 300 : 2500 }, signal);
          if (p.count !== 1) no.push(`"${f.name}": ${p.count ? `${p.count} fields have this name: take its number` : `no field has exactly this name${p.like?.length ? `. Like it: ${p.like.join(", ")}` : ""}`}`);
          else if (p.password) no.push(`"${f.name}": a secret field, the user types it`);
          else ids.push({ el: p.id, text: f.text, name: f.name });
        }
        const p = ids.length ? await ask(line, { do: "fill", fields: ids.map(({ el, text }) => ({ el, text })) }, signal, 120_000) : { out: [] };
        p.out.forEach((o: any, i: number) => o.why && no.push(`"${ids[i].name}": ${o.why}`));
        r = { do: "fill", ok: no.length < all.length, why: no.join("; ") || undefined, value: no.join("; "), count: all.length - no.length };
      } else if ((s.do === "click" || s.do === "type") && s.name && !s.id) {
        // By its name alone: the step before may have brought it on the page, nobody has read it yet.
        const p = await ask(line, { do: "one", tab: page.tab, name: s.name, field: s.do === "type", ms: 4000 }, signal);
        if (p.count !== 1) r = { do: s.do, ok: false, why: p.count ? `${p.count} things are named "${s.name}": read, and take the number of the right one` : `nothing in the page is named exactly "${s.name}"${p.like?.length ? `. Like it: ${p.like.join(", ")}` : ""}` };
        else if (p.password) r = { do: s.do, ok: false, why: "this is a secret field: the user types it" };
        else {
          const { name: _n, ...rest } = s;
          [r] = await inPage(page, win, [{ ...rest, id: p.id }], pc, signal);
        }
      } else if (s.do === "read" && !(outside && s.changes)) {
        const now = await ask(line, { do: "active", window: page.window }, signal, 4000);
        if (!now || (now.url && NOT_THESE.test(now.url))) r = await byWindows(s);
        else {
          page.tab = now.tab;
          const p = await ask(line, { do: "read", tab: page.tab, find: s.find || undefined, settle: s.changes ? 2500 : 600 }, signal, 60_000);
          r = { do: "read", ok: true, title: p.title, elements: p.elements as El[], page: { where: p.where, found: p.found, down: p.down, late: p.late } };
        }
      } else if (s.do === "scroll") {
        const p = await ask(line, { do: "scroll", tab: page.tab, lines: s.lines, to: s.to }, signal);
        r = { do: "scroll", ok: !p.why, why: p.why };
      } else if ((s.do === "click" || s.do === "type") && mineToo(s.id)) {
        const p = await ask(line, { do: s.do, el: s.id, double: s.double, right: s.right, mouse: s.mouse, text: s.text, add: s.add, enter: s.enter }, signal);
        if (p.gone) r = { do: s.do, ok: false, why: "it is not in the page any more: read again" };
        else if (p.mouse) {
          // The helper brought it on the screen; Windows finds it there by its name.
          const [seen] = await pc({ window: win.id, program: win.program, steps: [{ do: "read" }] }, signal), l = (seen?.elements ?? []).filter((e) => !e.off && e.name.replace(/\s+/g, " ").trim() === p.name), fit = l.length > 1 ? l.filter((e) => e.role === p.role) : l;
          r = fit.length === 1 ? await byWindows({ do: "click", id: fit[0].id, double: s.double, right: s.right }) : { do: "click", ok: false, why: "the mouse does not find it: try the keys tab and enter" };
          outside = true;
        } else r = { do: s.do, ok: !p.why, why: p.why, value: p.value, still: Boolean(p.same) };
      } else if (/^(hover|drag|draw)$/.test(s.do) && [s.id, s.onto, ...(s.with ?? [])].some(mineToo)) {
        // The mouse itself is wanted: the same things, by the numbers that Windows gives them.
        const [seen] = await pc({ window: win.id, program: win.program, steps: [{ do: "read" }] }, signal), own = (id: unknown) => { if (!mineToo(id)) return id; const n = s.names?.[String(id)], l = (seen?.elements ?? []).filter((e) => !e.off && n && e.name.replace(/\s+/g, " ").trim() === n); return l.length === 1 ? l[0].id : null; };
        const { names: _n, ...rest } = s, to = { ...rest, id: own(s.id), ...(s.onto ? { onto: own(s.onto) } : {}), ...(s.with ? { with: s.with.map(own) } : {}) };
        r = [to.id, ...(s.onto ? [to.onto] : []), ...(to.with ?? [])].includes(null) ? { do: s.do, ok: false, why: "the mouse does not find it on the screen: scroll to it, then read again" } : await byWindows(to);
      } else if (s.do === "wait" && (s.until || s.gone)) {
        const until = Date.now() + s.ms, want = String(s.until || s.gone);
        let there = false;
        do {
          there = (await ask(line, { do: "read", tab: page.tab }, signal, 20_000)).elements.some((e: El) => `${e.name} ${e.value}`.toLowerCase().includes(want.toLowerCase()));
          if (there === Boolean(s.until)) break;
          await new Promise((ok) => setTimeout(ok, 400));
        } while (Date.now() < until && !signal?.aborted);
        r = { do: "wait", ok: true, count: there === Boolean(s.until) ? 1 : 0 };
      } else r = await byWindows(s);
    } catch (e: any) {
      if (signal?.aborted) throw e;
      // What only looks can be done the other way; what acts is never done twice.
      r = s.do === "read" ? await byWindows(s) : { do: s.do, ok: false, why: String(e?.message ?? e) };
    }
    done.push(r);
    if (!r.ok) break;
  }
  return done;
}
