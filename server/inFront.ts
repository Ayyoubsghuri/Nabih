/**
 * The small window works on the computer, in front of the user: pages, songs and files open in the programs of the user,
 * never in the browser or the side panel of Nabih, which the user does not see from there.
 */
import { chessAsk } from "./chess.ts";
import path from "path";
import { WITH_WINDOW } from "./screen.ts";
import { type Win, onPc, pcReady, stepAside } from "./windows.ts";
import { playsSong } from "./toolHints.ts";
import { workPath } from "./config.ts";
import { electron } from "./render.ts";

/** What stays in the small window when no file is spoken of: the hands on the computer, and what answers a question. */
export const ON_PC = new Set([...WITH_WINDOW, "youtube", "browser_open", "open_file", "schedule_task", "send_to_phone", "windows_settings", "outlook"]);
/** These work in Nabih's own browser or side panel: never from the small window. */
export const IN_PANEL = ["browser_do", "browser_look", "browser_save", "web_scrape", "web_download", "automate_browser", "open_in_studio", "board"];

export type Media = { what: "pause" | "play" | "next" | "previous" } | { what: "volume"; value: string };
const NEXT = /^(?:(?:play |go to )?(?:the )?next(?: (?:one|song|video|track))?|skip(?: (?:it|this|this one|the song|song))?|(?:la |le |chanson |vid[ée]o )?suivante?|(?:الأغنية )?(?:التالية|التالي|لي بعدها|اللي بعدها))$/i;
const PREVIOUS = /^(?:(?:play |go to )?(?:the )?previous(?: (?:one|song|video|track))?|(?:la |le |chanson |vid[ée]o )?pr[ée]c[ée]dente?|(?:الأغنية )?(?:السابقة|السابق|لي قبلها|اللي قبلها))$/i;
/** "Pause", "next song", "louder": for what plays on the computer, in any program. direct: what directWeb says of a page with a video. */
export function mediaAsk(ask: string, direct: { name: string; args: Record<string, any> } | null): Media | null {
  const t = ask.trim().replace(/[.!?؟]+$/, "").trim();
  // "Continue" goes on with the work.
  if (/^(?:continue|كمل)$/i.test(t)) return null;
  if (NEXT.test(t)) return { what: "next" };
  if (PREVIOUS.test(t)) return { what: "previous" };
  const s = direct?.name === "browser_do" ? direct.args.steps?.[0] : null;
  if (s?.do === "pause" || s?.do === "play") return { what: s.do };
  return s?.do === "volume" ? { what: "volume", value: String(s.value) } : null;
}
const SAID: Record<string, Record<Media["what"], string>> = {
  en: { pause: "Paused.", play: "Playing again.", next: "Next one.", previous: "Previous one.", volume: "Volume changed." },
  fr: { pause: "En pause.", play: "La lecture reprend.", next: "Suivant.", previous: "Précédent.", volume: "Volume changé." },
  ar: { pause: "تم الإيقاف المؤقت.", play: "استأنفت التشغيل.", next: "التالي.", previous: "السابق.", volume: "تم تغيير الصوت." },
};
/** What was done, or null when nothing plays that Windows knows of: then the model looks at the window. */
export async function doMedia(m: Media, lang: string, signal?: AbortSignal): Promise<string | null> {
  if (!pcReady()) return null;
  const [r] = await onPc({ steps: [{ do: "media", ...m }] }, signal);
  return r?.ok && Number(r.count) > 0 ? (SAID[lang] ?? SAID.en)[m.what] : null;
}
/** Before a song starts, what plays stops: never two at once. */
export async function quiet(signal?: AbortSignal): Promise<void> {
  const { pauseOwn } = await import("./browser.ts");
  await Promise.all([pauseOwn(), pcReady() ? onPc({ steps: [{ do: "media", what: "pause" }] }, signal ? AbortSignal.any([signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000)) : null].map((p) => Promise.resolve(p).catch(() => null)));
}

const FULL = /[\s,،]*(?:(?:and|then|et|puis|و)[\s,،]+)*(?:(?<!\p{L})(?:make|put|set|turn|go|play|watch|show|open|mets?|passe[rz]?|و?دير|و?ديرو|و?حط|و?خلي|و?كبر)(?:و|ه|ها|هو)?\s+)?(?:(?:it|that|the (?:video|song)|la vid[ée]o|le|la|الفيديو)\s+)?(?:(?:in|on|to|into|as|en|sur|ف|في|على)\s*)?(?:the |a |ال)?(?<!\p{L})(?:full[\s-]?screen(?:ed)?(?: mode)?|plein[\s-]?[ée]cran|(?:ملء|ملئ) الشاشة|شاشة كاملة|الشاشة كاملة|فول ?سكرين)(?!\p{L})(?:\s+(?:it|the video|mode))?/iu;
const LEAVE = /^\W*(?:exit|leave|quit|close|stop|sors|sortir|quitte[rz]?|خرج|اخرج|حيد|سد)(?!\p{L})/iu;
/** "… and put it full screen": the request without it. */
export const splitFull = (ask: string): { rest: string; full: boolean } => { const rest = ask.replace(FULL, " ").replace(/\s+/g, " ").trim(); return { rest, full: FULL.test(ask) }; };
/** Only "full screen" or "exit full screen", for what is on the screen. */
export const fullAsk = (ask: string): "on" | "off" | null => {
  const { rest, full } = splitFull(ask.trim().replace(/[.!?؟]+$/, ""));
  return !full ? null : LEAVE.test(ask) && /^\p{L}+(?: (?:the|from|of|du|de|من))*$/iu.test(rest) ? "off" : /^(?:please|now|svp|stp|عافاك|من فضلك|\W)*$/iu.test(rest) ? "on" : null;
};
/** "Open YouTube, search for X and play it, full screen": what to play there, in whichever way it is said. */
export function playAsk(ask: string): { name: string; args: Record<string, unknown>; only: true } | null {
  const { rest, full } = splitFull(ask.trim().replace(/[.!?؟]+$/, ""));
  if (!rest || chessAsk(ask) || rest.length > 200 || rest.includes("\n") || /spotify|deezer|soundcloud|netflix|anghami|\bvlc\b/i.test(rest)) return null;
  const AND = "(?:\\s*[,،]\\s*|\\s+)(?:(?:and then|and|then|et puis|et|puis|و|ومن بعد)\\s*)*", GO = "(?:open|go to|launch|start|ouvre[zr]?|va sur|lance[zr]?|[اأ]?فتح|حل|دخل ل|سير ل)\\s*(?:up |my |the |mon |le |ليا |لي )*";
  let t = rest.replace(/^(?:(?:please|pls|can you|could you|nabih|svp|stp|عافاك|من فضلك)[\s,،]+)+/i, ""), tube = /you ?tube|يوتيوب/i.test(t);
  const browser = new RegExp(`^${GO}(?:(?:google )?chrome|(?:microsoft |ms )?edge|firefox|brave|opera|browser|navigateur|كروم|(?:ال)?متصفح)${AND}`, "iu"), site = new RegExp(`^(?:${GO})?(?:you ?tube(?:\\.com)?|(?:ال)?يوتيوب)${AND}`, "iu");
  const from = t;
  t = t.replace(browser, "").replace(site, "");
  if (!tube && !full && t === from) return null;
  t = t.replace(/\s+(?:in|on|from|sur|dans|في|ف|من)\s*(?:you ?tube|(?:ال)?يوتيوب)$/i, "").trim();
  const PLAYS = /(?:\s*[,،]\s*(?:(?:and|then|et|puis|و)\s*)*|\s+(?:(?:and|then|et|puis|و)\s*)+)(?:play|watch|start|open|click|launch|joue[rz]?|lance[rz]?|[ée]coute[rz]?|mets?|شغل|خدم|حل|فتح)(?:ه|ها|و|ليا|لي)?(?:\s+(?:on|it|the|that|a|one|any|first|1st|official|top|video|song|result|la|le|premi[eè]re?|vid[ée]o|chanson|الأول|الاول|الأولى|فيديو|الفيديو|أغنية))*$/iu;
  const found = /^(?:search|look|find|cherche[rz]?|recherche[rz]?|ابحث|بحث|قلب)(?:\s+(?:for|up|about|ليا|لي|عن|على))*\s+(\S.*)$/iu.exec(t);
  const what = found ? (PLAYS.test(found[1]) || full ? found[1].replace(PLAYS, "") : "") : playsSong(t) ? t.replace(/^\S+(?:\s+(?:on|to|me|moi|ليا|لي)(?=\s))*\s+/u, "") : "";
  const query = what.replace(/\s+(?:in|on|from|sur|dans|في|ف|من)\s*(?:you ?tube|(?:ال)?يوتيوب)$/i, "").replace(/^["«']|["»']$/g, "").trim();
  if (query.length < 2 || /^(?:it|something|music|any\w*|a (?:song|video)|une chanson|quelque chose|شي حاجة)$/i.test(query) || /\b(?:and|then|et|puis)\s+(?:get|make|save|give|tell|extract|download|open|pause|write|search|send|go|fais|donne|t[ée]l[ée]charge)\b/i.test(query)) return null;
  return { name: "youtube", args: { action: "play", query }, only: true };
}
/** The window the user has under the small one. */
export const titleInFront = async (signal?: AbortSignal) => (await onPc({ steps: [{ do: "under" }] }, signal))[0]?.windows?.[0]?.title;
const BROWSER = /^(?:chrome|msedge|firefox|brave|opera|vivaldi|chromium)$/i, plainTitle = (t: string) => t.normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
/** The video in front goes full screen (or out of it), as with the key of its player. title: of a page that was just opened, waited for. */
export async function fullScreen(o: { title?: string; off?: boolean; opened?: boolean; signal?: AbortSignal; wait?: number }): Promise<boolean> {
  if (!pcReady()) return false;
  const room = stepAside(), want = plainTitle(o.title ?? "").slice(0, 25), until = Date.now() + (o.opened ? o.wait ?? 15_000 : 0);
  try {
    let w: Win | undefined;
    for (const half = Date.now() + (until - Date.now()) / 2; ; await new Promise((ok) => setTimeout(ok, 500))) {
      const all = (await onPc({ steps: [{ do: "under" }] }, o.signal))[0]?.windows ?? [], tubes = all.filter((x) => BROWSER.test(x.program) && /you ?tube/i.test(x.title));
      // The name of a video may be shown in another language than the one it was found in.
      w = o.opened ? (want ? tubes.find((x) => plainTitle(x.title).includes(want)) : undefined) ?? (Date.now() > half ? tubes.find((x) => !/^(?:\(\d+\) )?youtube(?: |$)/i.test(x.title)) : undefined) : tubes[0]?.id === all[0]?.id ? tubes[0] : all.find((x) => BROWSER.test(x.program) || /vlc|mpv|media|movies|video/i.test(x.program));
      if (w || Date.now() >= until || o.signal?.aborted) break;
    }
    if (!w || o.signal?.aborted) return false;
    // The player listens to its keys a moment after the name of the page is there.
    if (o.opened && o.wait === undefined) await new Promise((ok) => setTimeout(ok, 1500));
    const tube = /you ?tube/i.test(w.title), key = tube || /vlc|mpv/i.test(w.program) ? (o.off ? "esc" : "f") : "f11";
    const [r] = await onPc({ window: w.id, program: w.program, steps: [{ do: "full", key, off: Boolean(o.off) }] }, o.signal);
    return Boolean(r?.ok && r.count);
  } finally { room(); }
}
export const FULL_SAID: Record<string, [string, string]> = { en: ["Full screen.", "Out of full screen."], fr: ["Plein écran.", "Plein écran quitté."], ar: ["ملء الشاشة.", "تم الخروج من ملء الشاشة."] };
/** It hands the work back: "please click Play yourself", "due to security restrictions I cannot…". */
export const GIVES_BACK = /\bmanually\b|\bby hand\b|\byourself\b|(?:security|privacy) (?:restrictions|protocols|reasons|policies)|(?:do not|don't) have (?:the )?permission|please (?:complete|click|press|type|do)\b|\b(?:cannot|can't|can not|unable to|not able to)\b.{0,40}\b(?:click|press|play|type|scroll|control|interact|switch|search|open|send|write|automatically|directly)|manuellement|vous-m[êe]me|toi-m[êe]me|je ne peux pas|يدوي|بنفسك|لا يمكنني|لا أستطيع|ما نقدرش/i;

/** It says that it has no hands: "I do not have direct access to web pages". */
export const NO_HANDS = /\b(?:do not|don't|does not) have (?:the |any )?(?:direct )?(?:access|ability|capability)|\b(?:cannot|can't|can not|unable to|not able to)\b.{0,60}\b(?:interact|open|click|scroll|access|browse|control)|pas (?:d'|un |l')?acc[èe]s (?:direct )?[àa]|ليس لدي (?:وصول|إمكانية)|ما ?عنديش (?:الوصول|access)/i;

const SHOWN = /\.(docx?|xlsx?|csv|pptx?|pdf|png|jpe?g|webp|gif|mp4|mp3|wav|txt|md)$/i;
let opener = async (file: string): Promise<string> => { const e = await electron(); return e ? await e.shell.openPath(file) : "no desktop"; };
/** For the tests. */
export const setFileOpener = (f: typeof opener) => (opener = f);
/** A document of the user, in its own program, in front. */
export async function showFile(file: string): Promise<boolean> {
  if (!SHOWN.test(file)) return false;
  return !(await opener(path.resolve(workPath(file))).catch((e) => String(e)));
}
