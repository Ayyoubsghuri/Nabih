/** What a website really has, and when the web was not looked at far enough: a small model stops at the first page, or makes an address up. */
import { answers, flat, keywords } from "./webRead.ts";

const GONE = /\b(404|page not found|not found|page introuvable|introuvable|page inexistante|n'existe (?:pas|plus)|does(?:n't| not) exist|no longer (?:exists|available)|can(?:'t|not) be found)\b|غير موجودة|لم يتم العثور على/i;
/** The site answers, and has no such page (its status says so, or only its words do). */
export const isGone = (s: { status?: number; title: string; text: string }) => s.status === 404 || s.status === 410 || GONE.test(s.title) || (s.text.length < 1500 && GONE.test(s.text.slice(0, 400)));

const NOISE = /^(?:search\w*|find\w*|look\w*|open|visit|show|give|tell|get|read|check|browse|surf|please|just|some|any|all|more|info\w*|details?|about|inside|deep\w*|from|there|their|this|that|have|has|does|can|you|me|my|want|need|know|web|website?s?|sites?|pages?|internet|online|google|url|link|cherche\w*|recherche\w*|trouve\w*|ouvre\w*|donne\w*|montre\w*|lis|regarde\w*|veux|moi|tout|toutes?|leur|leurs|avec|https?|www|com|org|net|gov|with|translate|text|[ولبف]?(?:ابحث|بحث|قلب|افتح|حل|دخل|ادخل|سير|عطيني|اعطني|قل|لي|ليا|موقع|الموقع|مواقع|صفحه|معلومات|كل|جميع|بغيت|اريد|شنو|ماذا|ديال|هذا|هاد))$/;
/** The words that say what is looked for, without "open the site and tell me" and without the name of the site. */
export function subjectOf(question: string, host = ""): string {
  const site = flat(host).split(/[^\p{L}\p{N}]+/u);
  const plain = question.replace(/https?:\/\/\S+|\b(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?/gi, " ");
  return keywords(plain).filter((w) => !NOISE.test(w) && !site.some((h) => h.length > 2 && (h === w || (w.length > 3 && h.includes(w))))).slice(0, 7).join(" ");
}

const ACT = /\b(?:play|click|scroll|fill|log ?in|sign ?in|type|press|download|upload|book|buy it|clique\w*|remplis\w*|connecte\w*|t[ée]l[ée]charge\w*|joue\w*)\b|شغل|اضغط|املأ|حمّل|تحميل|حمل/i;
const ASKS = /[?؟]|\b(?:what|which|who|when|where|why|how|find|search\w*|look (?:for|up|in)|info\w*|tell|give|list|price|details?|compare|summar\w*|explain|latest|quel\w*|qui|quand|o[uù]|comment|combien|pourquoi|cherch\w*|trouv\w*|donne\w*|prix|r[ée]sum\w*|explique\w*|compar\w*|liste|chno|chnou|fin|kifach|ch7al|3tini|9leb|qleb)\b|شنو|ما هو|ما هي|ماهي|ماهو|كم|كيف|متى|أين|اين|لماذا|من هو|ابحث|بحث|قلب|معلومات|عطيني|أعطني|اعطني|ثمن|سعر|شحال|بشحال|فين|كيفاش|لخص|قارن/i;
/** Something is to be known, not only a page to be shown or used. */
export const wantsInfo = (question: string) => ASKS.test(question) && !ACT.test(question);

export interface Lead { url: string; text: string }
/** Where a site leads, with its real addresses: what speaks of the subject first, then its menu in its own order. */
export function leadsOf(links: Lead[], base: string, subject: string, max: number): string {
  let origin = "";
  try { origin = new URL(base).origin; } catch { return ""; }
  const words = keywords(subject), seen = new Set<string>();
  const rate = (l: Lead) => { let p = l.url; try { p = decodeURIComponent(l.url); } catch { /* as it is */ } const f = flat(`${l.text} ${p.slice(origin.length).replace(/[-_/.]+/g, " ")}`); return words.filter((w) => f.includes(w)).length; };
  let left = max;
  return links
    .filter((l) => l.text.trim().length > 1 && !seen.has(l.url) && seen.add(l.url))
    .map((l, i) => ({ l, i, n: rate(l) })).sort((a, b) => b.n - a.n || a.i - b.i)
    .map(({ l }) => `${l.text.replace(/\s+/g, " ").trim().slice(0, 48)} → ${l.url.startsWith(`${origin}/`) ? l.url.slice(origin.length) : l.url}`)
    .filter((s) => s.length < 200 && (left -= s.length + 3) > 0).join(" | ");
}

export interface Onward { name: string; args: Record<string, unknown> }
let onward: Onward | null = null;
/** The next look at the web that is still missing for an answer, or null. */
export const goFurther = () => onward;
export const setFurther = (o: Onward | null) => { onward = o; };
/** The page does not speak of what is asked: the site is to be searched. */
export function needsMore(text: string, subject: string): boolean {
  return Boolean(subject) && answers(text, subject) < 0.6;
}
