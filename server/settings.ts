/**
 * "Turn on Bluetooth", "make the screen darker": the settings of Windows that a program can change are changed directly (data/apps/settings.ps1);
 * for all the others the right page of the Settings is opened, and the model goes on there with control_windows.
 */
import fs from "node:fs";
import path from "node:path";
import { timed } from "./clock.ts";
import { workPath } from "./config.ts";
import type { ToolOutput } from "./files.ts";
import { REFUSED, agreed, isReadOnly } from "./folder.ts";
import { officeHand } from "./office.ts";

export interface SetDid { do: string; ok: boolean; why?: string; value?: string }
type Hand = (ask: { steps: object[] }, signal?: AbortSignal) => Promise<SetDid[]>;
const office = officeHand<{ steps: object[] }, SetDid>("settings.ps1", "Windows");
let real: Hand = office.ask;
/** For the tests. */
export const setSettingsHand = (f: Hand) => (real = f);

export const SETTINGS_DO = ["state", "volume", "mute", "microphone", "brightness", "bluetooth", "wifi", "dark_mode", "wallpaper", "screen_off", "sleep_after", "power_mode", "lock", "open_page"] as const;
/** The pages of the Settings, by what people call them. */
const PAGES: Array<[string, RegExp]> = [
  ["nightlight", /night ?light|blue light|[ée]clairage nocturne|ضوء ليلي|الضوء الليلي/i], ["display", /display|screen|resolution|scale|[ée]cran|الشاشة/i], ["bluetooth", /bluetooth|devices?|بلوتوث/i], ["printers", /print|imprim|طابع/i], ["network-wifi", /wi-?fi|وي ?فاي/i], ["network-vpn", /vpn/i], ["network-airplanemode", /airplane|flight|avion|الطيران/i], ["network-mobilehotspot", /hotspot|partage de connexion|نقطة اتصال/i], ["network", /network|internet|r[ée]seau|الشبكة/i],
  ["sound", /sound|audio|speaker|microphone|son\b|الصوت/i], ["notifications", /notif|do not disturb|focus|إشعار/i], ["batterysaver", /battery|batterie|البطارية/i], ["powersleep", /power|sleep|veille|الطاقة/i], ["storagesense", /storage|disk|stockage|التخزين/i], ["multitasking", /multitask|snap/i], ["clipboard", /clipboard|presse-papiers|الحافظة/i], ["about", /about|pc name|specs|[àa] propos|حول/i],
  ["personalization-background", /background|wallpaper|fond|خلفية/i], ["colors", /colou?r|couleur|ألوان/i], ["themes", /theme|th[èe]me|سمة/i], ["lockscreen", /lock screen|verrouillage|شاشة القفل/i], ["taskbar", /task ?bar|barre des t[âa]ches|شريط المهام/i], ["fonts", /fonts?|polices?|خطوط/i], ["personalization", /personali[sz]/i],
  ["defaultapps", /default (app|browser)|par d[ée]faut|الافتراضي/i], ["startupapps", /start-?up|d[ée]marrage|بدء التشغيل/i], ["appsfeatures", /apps?|programs?|uninstall|applications?|تطبيق|برامج/i], ["yourinfo", /account|compte|حساب/i], ["signinoptions", /sign-?in|password|pin|hello|connexion|كلمة/i], ["dateandtime", /\bdate|\btime|clock|heure|الوقت|التاريخ/i], ["regionlanguage", /language|region|keyboard|langue|clavier|لغة|لوحة المفاتيح/i],
  ["easeofaccess-display", /accessib|text size|taille du texte|حجم النص/i], ["mousetouchpad", /mouse|touch ?pad|souris|الفأرة/i], ["privacy", /privacy|camera|confidentialit|الخصوصية/i], ["windowsupdate", /update|mise [àa] jour|تحديث/i], ["gaming-gamemode", /gam(e|ing)|jeu/i],
];
export const pageFor = (t: string) => { const w = t.trim().replace(/^ms-settings:/i, ""); return PAGES.find(([k]) => k === w.toLowerCase())?.[0] ?? PAGES.find(([, re]) => re.test(w))?.[0] ?? ""; };

/** "Turn on Bluetooth", "make the screen darker". Not what a page or a file is about. */
export const SETTINGS_RE = /\bluminosit[ée]|\b(bluetooth|brightness|brighter|dimmer|wi-?fi|dark mode|light mode|dark theme|night ?light|wallpaper|airplane mode|battery|power mode|battery saver|mode sombre|mode clair|fond d'[ée]cran|batterie)\b|\b(screen|display|[ée]cran)\b.{0,30}\b(dark(er)?|bright(er)?|dim(mer)?|light(er)?|off|sleep|sombre|clair|lumineux)\b|\b(dim|brighten|darken)\b.{0,20}\b(screen|display)\b|\b(volume|sound) (to|at|up|down|[àa]) ?\d|\b(set|put|turn|mets?)\b.{0,15}\bvolume\b|\b(mute|unmute)\b.{0,20}\b(computer|pc|microphone|mic|sound)\b|\b(computer|pc|windows|system) settings?\b|\bsettings? (of|in) (windows|my (pc|computer))\b|\b(param[èe]tres|r[ée]glages) (de |du )?(windows|pc|syst[èe]me)\b|\block (my |the )?(pc|computer|screen)\b|\bdefault (app|browser)s?\b|\bdo not disturb\b|بلوتوث|السطوع|الإضاءة|الاضاءة|سطوع|ضوء الشاشة|الشاشة.{0,15}(أغمق|أفتح|مظلم|مضي)|(نقص|زيد|خفض|ارفع|قلل).{0,12}(الضو|الإضاءة|الصوت|الشاشة)|الوضع (الداكن|الليلي|المظلم)|الواي ?فاي|الويفي|خلفية (الشاشة|سطح المكتب|الحاسوب)|البطارية|إعدادات (ويندوز|الحاسوب|الكمبيوتر|الجهاز)/i;

const ABOUT = /\b(this|that|the|in|on) (page|document|video|photo|picture|site|website|file|e-?mail|slide|text|table|cell)s?\b|\b(write|report|article|essay|buy|price|compare|best|search|google|phone|car|password|song|play|explain|history)\b|^\W*(what|who) (is|are) (a |the )?[\w -]{2,20}\??$|اكتب|تقرير|ثمن|ابحث|ما هو/i;
/** A setting of this computer is meant. */
export const forSettings = (t: string) => t.length < 300 && SETTINGS_RE.test(t) && !(ABOUT.test(t) && !/\b(wallpaper|background)\b|خلفية/i.test(t));

const yes = (v: unknown) => !/^(false|off|no|0|non|لا)$/i.test(String(v ?? true).trim());
/** One step as the script gets it, or why not. */
export function checkedSetting(x: any): Record<string, any> | string {
  const what = String(x?.do ?? x?.what ?? "").toLowerCase(), v = String(x?.value ?? x?.on ?? "").trim();
  switch (what) {
    case "state": case "lock": return { do: what };
    case "volume": case "brightness": {
      const n = Number(v.replace(/%$/, ""));
      if (!v || !Number.isFinite(n) || Math.abs(n) > 100) return `${what} needs value: 0 to 100, or +20, -20`;
      return /^[+-]/.test(v) ? { do: what, by: Math.round(n) || 1 } : { do: what, value: Math.round(n) };
    }
    case "mute": case "microphone": case "bluetooth": case "wifi": case "dark_mode": return { do: what, on: yes(x.value ?? x.on) };
    case "screen_off": case "sleep_after": { const n = /^(never|jamais|أبدا)$/i.test(v) ? 0 : Number(v.replace(/\s*min\w*$/i, "")); return v && Number.isInteger(n) && n >= 0 && n <= 1440 ? { do: what, value: n } : `${what} needs value: minutes, 0 = never`; }
    case "power_mode": return /^(fast|balanced|saver)$/.test(v) ? { do: what, mode: v } : "power_mode: value = fast, balanced or saver";
    case "wallpaper": {
      if (!v) return "wallpaper needs value: the path of a picture";
      const f = path.isAbsolute(v) ? v : workPath(v);
      return /\.(jpe?g|png|bmp|webp)$/i.test(f) && fs.existsSync(f) ? { do: what, file: path.resolve(f) } : `there is no picture "${v}"`;
    }
    case "open_page": { const p = pageFor(v); return p ? { do: what, page: p } : `no page of the Settings is known for "${v}": open "ms-settings:" with control_windows and look for it there`; }
    default: return `unknown: do = ${SETTINGS_DO.join(", ")}`;
  }
}
const NAMES: Record<string, string> = { volume: "Volume", mute: "Sound", microphone: "Microphone", brightness: "Light of the screen", bluetooth: "Bluetooth", wifi: "Wi-Fi", dark_mode: "Colours of Windows", wallpaper: "Background", screen_off: "The screen goes dark", sleep_after: "The computer sleeps", power_mode: "Power", lock: "The computer is locked", open_page: "Open in the Settings" };
export async function windows_settings(a: Record<string, any>, signal?: AbortSignal): Promise<ToolOutput> {
  const given = (Array.isArray(a.steps) ? a.steps : [a]).slice(0, 12), steps: Record<string, any>[] = [];
  for (const x of given) { const s = checkedSetting(x); if (typeof s === "string") return { text: `ERROR: ${s}.` }; steps.push(s); }
  if (isReadOnly() && steps.some((s) => s.do !== "state")) return { text: "ERROR: read-only mode is on: nothing is changed." };
  // Without the network an online model cannot even say that it is done.
  if (steps.some((s) => s.do === "wifi" && !s.on) && !(await agreed("TURN OFF the Wi-Fi", "This computer is without internet until it is turned on again.", true))) return { text: REFUSED };
  const did = await timed("windows", () => real({ steps }, signal));
  const l = did.map((d, i) => (d.ok ? (d.do === "state" ? `Now: ${d.value}.` : `${NAMES[d.do] ?? d.do}${d.value ? `: ${d.value}` : ""}.`) : `NOT done, ${d.do}: ${d.why}.${/^(bluetooth|wifi|brightness|power_mode)$/.test(d.do) ? ` The page for it: do "open_page", value "${d.do === "brightness" ? "display" : d.do === "power_mode" ? "power" : d.do}".` : ""}${steps[i] ? "" : ""}`));
  const page = did.some((d) => d.ok && d.do === "open_page");
  return { text: `${did.length && did.every((d) => !d.ok) ? "ERROR: " : ""}${l.join("\n")}${page ? "\nThe page is open on the screen. To change something there go on with control_windows, window = \"Settings\" (read, then click)." : ""}` };
}
