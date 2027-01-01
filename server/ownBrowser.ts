/**
 * "Open YouTube", "play a song": in the browser of the user, or in the one of Nabih? The user is asked, once for a conversation, and not
 * when they name it. In their own browser Nabih only opens the page: it cannot press pause or read what is there.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { helperBrowser } from "./browserHelper.ts";
import { askWords } from "./folder.ts";
import { electron } from "./render.ts";

/** What the user named: Chrome, Edge, or another one ("usual": that of Windows). */
export type Named = boolean | "Edge" | "usual";
/** The browser for a page: the one the user names, else the one that has the helper of Nabih, else the usual one. */
export const browserFor = (named: Named): "Chrome" | "Edge" | null => (named === "usual" ? null : named === "Edge" ? "Edge" : named ? "Chrome" : helperBrowser());
/** In the browser of the user, where they are signed in. */
export async function openPage(url: string, named: Named): Promise<void> {
  const dirs = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA].filter(Boolean) as string[];
  const which = browserFor(named), place = which === "Edge" ? ["Microsoft", "Edge", "Application", "msedge.exe"] : ["Google", "Chrome", "Application", "chrome.exe"];
  const exe = which && process.platform === "win32" ? dirs.map((d) => path.join(d, ...place)).find((f) => fs.existsSync(f)) : undefined;
  const e = exe ? null : await electron();
  if (e) return void (await e.shell.openExternal(url));
  const [run, args] = exe ? [exe, [url]]
    : process.platform === "win32" ? [path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "rundll32.exe"), ["url.dll,FileProtocolHandler", url]]
    : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  return new Promise((ok, no) => { const c = spawn(run, args, { detached: true, stdio: "ignore" }); c.once("error", no); c.once("spawn", () => (c.unref(), ok())); });
}
let opener = openPage;
/** For the tests. */
export const setOpener = (f: typeof openPage) => (opener = f);
export const openTheirs: typeof openPage = (url, named) => opener(url, named);

const CHROME = /\bchrome\b|كروم/i;
const OURS = /\b(nabih)('s)? (own )?browser\b|\b(in|inside|with|dans|avec) (nabih)\b|\bside panel\b|\bnavigateur d'?e? ?(nabih)\b|متصفح (نبيه|nabih)/i;
const THEIRS = /\b(chrome|edge|firefox|brave|opera|vivaldi)\b|\b(my|desktop|default|usual|normal) (own |desktop |default )?browser\b|\bmon (propre )?navigateur\b|كروم|متصفحي|المتصفح ديالي/i;
/** "browser", "msedge", "youtube.com": a model that opens a browser by itself takes the one with the helper. Null: not a browser, or the user named it. */
export function helperInstead(what: string, ask: string): string | null {
  const w = what.trim(), to = helperBrowser();
  if (!to || THEIRS.test(ask)) return null;
  if (/^(https?:\/\/|www\.)\S+$/i.test(w) || /^[a-z0-9-]+(\.[a-z0-9-]+)*\.(com|org|net|ma|fr|io|tv)(\/\S*)?$/i.test(w)) return /^https?:/i.test(w) ? w : `https://${w}`;
  return /^((the|a|my|web|internet|default)\s+)*(browser|navigateur|متصفح)$|^(google\s+)?chrome(\.exe)?$|^(microsoft\s+|ms)?edge(\.exe)?$/i.test(w) ? (to === "Edge" ? "msedge" : "chrome") : null;
}
export const namedBrowser = (t: string): "mine" | "nabih" | null => (OURS.test(t) ? "nabih" : THEIRS.test(t) ? "mine" : null);

const WORDS: Record<string, [string, string, string]> = {
  en: ["Which browser?", "My browser", "Nabih's browser"], fr: ["Dans quel navigateur ?", "Mon navigateur", "Celui de Nabih"], ar: ["في أي متصفح؟", "متصفحي", "متصفح Nabih"],
};
const chosen = new Map<string, { which: "mine" | "nabih"; at: number }>(), opened = new Map<string, Set<string>>();

export interface Video { id: string; title: string }
/** The first videos YouTube gives, without opening anything. */
export async function findVideos(query: string, signal?: AbortSignal): Promise<Video[]> {
  const r = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`, { headers: { "Accept-Language": "en", "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36" }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(9000)]) : AbortSignal.timeout(9000) });
  const page = await r.text(), out: Video[] = [];
  for (const m of page.matchAll(/"videoRenderer":\{"videoId":"([\w-]{11})"[\s\S]{0,4000}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/g)) if (!out.some((v) => v.id === m[1])) out.push({ id: m[1], title: JSON.parse(`"${m[2]}"`) });
  return out.slice(0, 20);
}

let finder = findVideos;
/** For the tests. */
export const setFinder = (f: typeof findVideos) => (finder = f);

export interface Open { tool: string; args: Record<string, any>; ask: string; conv: string; lang: string; /** The page open in Nabih's browser. */ page: string; /** Asked in the small window: in front of the user, always. */ front?: boolean; /** For the tests: how long to wait for the page. */ wait?: number; signal?: AbortSignal; say?: (t: string) => void }
/** What was done in the browser of the user; null: Nabih's own browser does it, as usual. */
export async function inTheirBrowser(o: Open): Promise<{ ok: boolean; text: string } | null> {
  const play = o.tool === "youtube", named = namedBrowser(o.ask), had = chosen.get(o.conv), W = WORDS[o.lang] ?? WORDS.en;
  let which = o.front ? "mine" : named ?? (had && Date.now() - had.at < 3_600_000 ? had.which : null);
  // A video is on in Nabih already: the next one goes there.
  if (!which && play && /youtu\.?be/.test(o.page)) which = "nabih";
  if (!which) {
    const said = await askWords(W[0], [W[1], W[2]], true);
    if (said === null) return { ok: false, text: "Not opened: the user closed the question (their browser, or Nabih's). Say in one sentence that nothing was opened. Do not open it another way." };
    which = said === W[1] || namedBrowser(said) === "mine" ? "mine" : "nabih";
  }
  if (!o.front) chosen.set(o.conv, { which, at: Date.now() });
  if (chosen.size > 200) chosen.delete(chosen.keys().next().value!);
  if (which === "nabih") return null;
  const chrome: Named = CHROME.test(o.ask) || (/\b(microsoft )?edge\b/i.test(o.ask) ? "Edge" : /\b(firefox|brave|opera|vivaldi)\b|\b(default|usual) browser\b/i.test(o.ask) && "usual"), more = "If the user asked for more than this (a search, a click, a text, full screen), it is NOT done yet: go on now with control_windows: read that window, then click or type with its [e…] numbers, or press keys. You CAN do it: never say that you cannot, and never ask the user to do it by hand. If nothing more was asked, say in one short sentence what was opened.", only = o.front ? `It is open on the screen of the user. ${more}` : "It is in the user's OWN browser: Nabih cannot pause it, press or read there. Say in one short sentence what was opened there.";
  let url = String(o.args.url ?? "").trim(), title = "";
  if (play && !url) {
    const query = String(o.args.query ?? "").trim();
    if (!query) return { ok: false, text: "ERROR: give query: what to play." };
    o.say?.("Looking for the video");
    const before = opened.get(o.conv) ?? new Set<string>(), again = o.args.other === true || o.args.other === "true";
    const v = (await finder(query, o.signal).catch(() => [] as Video[])).filter((x) => !again || !before.has(x.id))[0];
    if (v) opened.set(o.conv, before.add(v.id)), (title = v.title);
    url = v ? `https://www.youtube.com/watch?v=${v.id}` : `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
  }
  if (!/^[a-z][\w+.-]*:/i.test(url)) url = `https://${url}`;
  if (!/^https?:\/\/[^\s"<>]+$/i.test(url)) return { ok: false, text: "ERROR: this is not the address of a page." };
  if (o.signal?.aborted) return { ok: false, text: "Stopped." };
  // Never two songs at once.
  if (play) await (await import("./inFront.ts")).quiet(o.signal);
  await openTheirs(url, chrome);
  if (o.front && play && title) {
    const { fullScreen, splitFull } = await import("./inFront.ts");
    if (splitFull(o.ask).full) {
      o.say?.("Full screen");
      const full = await fullScreen({ title, opened: true, signal: o.signal, wait: o.wait }).catch(() => false);
      return { ok: true, text: full ? `Done: "${title}" plays on YouTube, in full screen. Say so in one short sentence.` : `Opened on YouTube: "${title}" ${url}. It could NOT be put in full screen by itself: with control_windows, window = "YouTube", press the key f. If that does not work either, say so.` };
    }
  }
  return { ok: true, text: play ? (title ? `Opened on YouTube: "${title}" ${url}. ${only}` : (o.front ? "The video was not found by itself: the results of YouTube are open. Read that window with control_windows and click the first video that fits." : `The video was not found by itself: the results of YouTube were opened, the user picks one. ${only}`)) : `Opened: ${url}. ${only}` };
}
