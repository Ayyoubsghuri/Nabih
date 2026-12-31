/** The bars of one chart measure one thing: 40 %, 12 companies and 1 refinery side by side say nothing. */
import { toNum } from "./files.ts";

const NUM = /\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?/g;
const PERCENT = /^(?:%|٪|per ?cent\b|pour ?cent\b|(?:في |ب)?ال?(?:مئة|مائة|مية|ميه))/iu;
const SCALE: Array<[string, RegExp]> = [["billion", /^(?:مليار\S*|ملايير|milliards?\b|billions?\b|bn\b|mrd\b)/iu], ["million", /^(?:مليون\S*|ملايين|millions?\b|mdh\b)/iu], ["thousand", /^(?:ألف|الف|آلاف|mille\b|thousands?\b)/iu]];
const MONEY = /^(?:(?:de|d'|of|من)\s*)?(?:ال)?(?:درهم|دراهم|dirhams?\b|dhs?\b|mad\b|euros?\b|€|\$|dollars?\b|دولار|أورو|يورو)/iu;
/** "from 14 to 17 million": the unit comes after the second number. */
const RANGE = /^(?:to|à|a|et|and|or|ou|إلى|الى|و|أو|-|–)\s*\d[\d.,\u00a0\u202f]*\s*/iu;
const JOINS = /^(?:in|en|to|for|from|with|and|dans|pour|avec|the|les?|la|des?|du|of|on|at|by|was|were|is|are|est|sont|في|من|إلى|الى|على|عن|مع|سنة|خلال|بعد|قبل|أو|ثم|هي|هو)(?![\p{L}])/iu;

/** What a figure measures where it is written; "" = nothing says it. */
function kind(after: string): string {
  let t = after.replace(/^[\s*)\]"»]+/, "");
  t = t.replace(RANGE, "");
  if (PERCENT.test(t)) return "%";
  let scale = "";
  for (const [name, re] of SCALE) if (re.test(t)) { if (/^mdh/i.test(t)) return "million money"; scale = name; t = t.replace(re, "").trimStart(); break; }
  if (MONEY.test(t)) return `${scale} money`.trim();
  if (scale) return `${scale} things`;
  return !JOINS.test(t) && /^\p{L}{3}/u.test(t) ? "things" : "";
}
/** True when two bars cannot be of the same unit, by the words that follow their figures in the material. */
export function mixedUnits(data: unknown, material: string): boolean {
  if (!Array.isArray(data)) return false;
  material = material.replace(/\[(?:p\.|§|slide)? ?[\d:]+\]/g, " "); // the time of a sentence is no figure
  const found = new Map<number, Set<string>>();
  const wanted = new Set(data.map((d: any) => Number(d?.value)).filter(Number.isFinite));
  for (const m of material.matchAll(NUM)) {
    const n = Number(toNum(m[0]));
    if (!wanted.has(n)) continue;
    if (!found.has(n)) found.set(n, new Set());
    found.get(n)!.add(kind(material.slice(m.index! + m[0].length, m.index! + m[0].length + 60)));
  }
  const known = [...found.values()].filter((kinds) => !kinds.has(""));
  return known.length > 1 && ![...known[0]].some((k) => known.every((kinds) => kinds.has(k)));
}
