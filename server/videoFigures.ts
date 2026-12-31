/** The figures a video says must be seen: on the map of their country, and side by side when they are compared. */
import { countryOf } from "./videoMap.ts";

const SCALE: Array<[RegExp, number]> = [
  [/^(trillions?|billions? de milliards|تريليون(?:ات)?)$/i, 1e12], [/^(billions?|milliards?|bn|مليارات|مليار)$/i, 1e9], [/^(millions?|mn|ملايين|مليون)$/i, 1e6], [/^(thousand|mille|آلاف|الف|ألف)$/i, 1e3],
];
const UNIT = "trillions?|billions?|bn|milliards?|millions?|mn|thousand|mille|تريليون(?:ات)?|مليارات|مليار|ملايين|مليون|آلاف|ألف|الف";
const MONEY = "US dollars?|dollars?|USD|euros?|EUR|pounds?|GBP|dirhams?|MAD|DH|دولار(?: أمريكي)?|يورو|درهم(?: مغربي)?|جنيه";
const FIGURE = new RegExp(`(US\\$|[$€£])?\\s?(\\d[\\d.,]*\\d|\\d)\\s*(${UNIT})?(?![\\p{L}])\\s*(%|(?:(?:de|d'|of|in)\\s*)?(?:${MONEY})(?![\\p{L}]))?`, "giu");
const COIN: Array<[RegExp, string]> = [[/\$|dollar|usd|دولار/i, "$"], [/€|euro|eur|يورو/i, "€"], [/£|pound|gbp|جنيه/i, "£"], [/dirham|mad|dh|درهم/i, "DH"], [/%/, "%"]];
export interface Said { shown: string; value: number; coin: string }

/** The figures with a unit in a text: "$173.27 billion", "4,1 billions de dollars", "12%". A year or a rank is none. */
export function figuresIn(text: string): Said[] {
  return [...String(text ?? "").replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).matchAll(FIGURE)].flatMap((m) => {
    const coin = COIN.find(([re]) => re.test(`${m[1] ?? ""}${m[4] ?? ""}`))?.[1] ?? "";
    if (!coin && !m[3]) return [];
    // "1,234,567" and "4,1".
    const digits = /,\d{3}(?!\d)/.test(m[2]) && !/,\d{1,2}$/.test(m[2]) ? m[2].replace(/,/g, "") : m[2].replace(",", ".");
    const n = Number(digits), scale = m[3] ? SCALE.find(([re]) => re.test(m[3]))?.[1] ?? 1 : 1;
    return Number.isFinite(n) ? [{ shown: m[0].replace(/\s+/g, " ").trim().replace(/[.,]$/, ""), value: n * scale, coin }] : [];
  });
}
const list = (v: any): any[] => (Array.isArray(v) ? v : v ? [v] : []);
const nameOf = (x: any) => String(typeof x === "object" ? x?.name ?? x?.label ?? x?.country ?? "" : x ?? "").trim();
/** The one country or place that a map scene is about. */
function placeOf(s: any): string {
  const all = [...new Set([...list(s.countries), ...list(s.places)].map(nameOf).filter(Boolean))], ids = new Set(all.map((n) => countryOf(n)?.id ?? n));
  return ids.size === 1 ? all[0] : "";
}
const LAST = /^\W*(the )?(end( of (the )?(report|video|presentation))?|fin( du rapport)?|merci|thank(s| you).*|conclusion|summary|résumé|النهاية|نهاية التقرير|شكرا.*|خاتمة|خلاصة)\W*$/i;
const seen = (s: any) => JSON.stringify([s.title, s.text, s.subtitle, s.caption, s.value, s.items, s.data, s.unit]);

/** The same scenes, with what they say shown; `notes` tells the model what was added; compare: a chart too (not when a video is changed: the user may have taken it out). The scenes given are not changed. */
export function showFigures(given: any[], compare = true): { scenes: any[]; notes: string[] } {
  const scenes = given.map((s) => (s && typeof s === "object" ? { ...s } : s)), notes: string[] = [], found: Array<{ label: string; f: Said }> = [];
  for (const s of scenes) {
    if (!s || typeof s !== "object") continue;
    const map = Boolean(s.countries || s.places) || s.type === "map", place = map ? placeOf(s) : "", said = figuresIn(`${s.text ?? ""} ${s.say ?? ""}`)[0];
    if (!place || !said) continue;
    found.push({ label: place, f: said });
    if (!list(s.data).length && !s.figure && !figuresIn(seen(s)).length) s.figure = said.shown;
  }
  const coins = new Set(found.map((x) => x.f.coin)), names = new Set(found.map((x) => x.label));
  const compared = scenes.some((s) => s?.type === "chart" || (s?.data && Object.keys(s.data).length > 1));
  if (found.length < 2 || found.length > 10 || coins.size !== 1 || names.size !== found.length || compared || !compare) return { scenes, notes };
  const top = Math.max(...found.map((x) => x.f.value)), low = Math.min(...found.map((x) => x.f.value)), coin = found[0].f.coin;
  if (!(low > 0)) return { scenes, notes };
  const text = scenes.map((s) => `${s?.title ?? ""} ${s?.say ?? ""}`).join(" "), ar = /[\u0600-\u06ff]/.test(text), fr = !ar && /[éèàêç]|\b(le|la|les|des|du|est|et)\b/i.test(text);
  const [k, word] = coin === "%" ? [1, ""] : low >= 1e9 ? [1e9, ar ? "مليار" : fr ? "milliards" : "billion"] : low >= 1e6 ? [1e6, ar ? "مليون" : fr ? "millions" : "million"] : [1, ""];
  const money = coin === "%" ? "%" : !ar && !fr && /^[$€£]$/.test(coin) ? `${coin}${k === 1e9 ? "bn" : k === 1e6 ? "m" : ""}` : [word, coin === "$" && ar ? "دولار" : coin === "DH" && ar ? "درهم" : coin].filter(Boolean).join(" ");
  const big = found.find((x) => x.f.value === top)!, small = found.find((x) => x.f.value === low)!, times = top / low, n = times >= 10 ? String(Math.round(times)) : times.toFixed(1);
  const subject = String(scenes[0]?.type === "title" || !scenes[0]?.type ? scenes[0]?.title ?? "" : "").trim();
  const chart: any = {
    type: "chart", chart: "bar", data: found.map((x) => ({ label: x.label, value: Number((x.f.value / k).toPrecision(6)) })),
    title: `${subject.length > 3 && subject.length <= 60 ? subject : ar ? "المقارنة" : fr ? "Comparaison" : "Side by side"}${money ? ` (${money})` : ""}`,
    ...(coin !== "%" && times >= 1.2 && found.length === 2 ? { text: ar ? `${big.label}: ${n} مرة ${small.label}` : fr ? `${big.label} : ${n} fois ${small.label}` : `${big.label}: ${n} times ${small.label}` } : {}),
  };
  const last = scenes.length - 1, end = scenes[last];
  // "End of report" says nothing: the comparison is the ending.
  if (end && !end.countries && !end.places && LAST.test(String(end.title ?? "").trim())) scenes[last] = { ...chart, ...(end.say ? { say: end.say } : {}) };
  else scenes.splice(end && (end.type === "title" || !end.type) && !end.countries ? last : last + 1, 0, chart);
  notes.push(`Nabih added a chart that compares ${found.map((x) => `${x.label} ${x.f.shown}`).join(", ")}, the figures of the maps`);
  return { scenes, notes };
}
