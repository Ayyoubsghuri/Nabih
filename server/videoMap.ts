/** The maps of the videos: the names the model gives become places and countries of the map kept in data/map. Drawn in viewer/videoMap.ts. */
import fs from "fs";
import path from "path";
import { DATA_DIR, workPath } from "./config.ts";
import { toNum } from "./files.ts";
import { findLayer, importLayer, km, nameColumn, readLayer } from "./gis.ts";

interface Country { id: string; iso: string[]; en: string; fr: string; ar: string; also: string[]; at: [number, number]; box: number[] }
type Town = [en: string, fr: string, ar: string, also: string, x: number, y: number, country: string, people: number, capital: number];
type Lang = "ar" | "fr" | "en";
export interface MapPoint { name: string; x: number; y: number; value?: number }
export interface MapScene {
  points: MapPoint[]; route: boolean; countries: string[]; values?: Record<string, number>; unit?: string; view?: number[];
  shapes?: Array<{ kind: "point" | "line" | "area"; name: string; c: number[][][] }>;
  lang: Lang;
}

const read = (f: string) => fs.readFileSync(path.join(DATA_DIR, "map", f), "utf-8");
/** The countries as the page takes them (text put in the page as it is). */
export const mapData = () => read("countries.json");

const norm = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u064b-\u0652\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/œ/g, "oe").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^(the|la|le|les|city of|ville de|مدينه) /, "").replace(/(^| )ال(?=\p{L}{3})/gu, "$1");
let index: { countries: Map<string, Country>; towns: Map<string, Town[]>; byId: Map<string, Country> } | null = null;
function names() {
  if (index) return index;
  const countries = new Map<string, Country>(), byId = new Map<string, Country>(), towns = new Map<string, Town[]>();
  for (const c of JSON.parse(mapData()).countries as Country[]) {
    byId.set(c.id, c);
    for (const n of [c.en, c.fr, c.ar, c.id, ...c.iso, ...c.also]) if (norm(n) && !countries.has(norm(n))) countries.set(norm(n), c);
  }
  const more: Record<string, string> = { usa: "USA", us: "USA", "united states": "USA", "etats unis d amerique": "USA", america: "USA", امريكا: "USA", uk: "GBR", england: "GBR", angleterre: "GBR", britain: "GBR", "great britain": "GBR", بريطانيا: "GBR", انجلترا: "GBR", uae: "ARE", emirates: "ARE", emirats: "ARE", امارات: "ARE", holland: "NLD", hollande: "NLD", هولندا: "NLD", turkey: "TUR", turquie: "TUR", "ivory coast": "CIV", "cote d ivoire": "CIV", "south korea": "KOR", "coree du sud": "KOR", "north korea": "PRK", "coree du nord": "PRK", "czech republic": "CZE", russia: "RUS", congo: "COG", "dr congo": "COD", drc: "COD", rdc: "COD", saudi: "SAU", سعوديه: "SAU", ksa: "SAU", maghreb: "MAR", sahara: "MAR", "western sahara": "MAR", "sahara occidental": "MAR" };
  for (const [n, id] of Object.entries(more)) if (byId.has(id)) countries.set(norm(n), byId.get(id)!);
  for (const t of JSON.parse(read("towns.json")) as Town[]) for (const n of new Set([t[0], t[1], t[2], ...t[3].split("|")].map(norm))) if (n) towns.set(n, [...(towns.get(n) ?? []), t]);
  return (index = { countries, towns, byId });
}
export const countryOf = (name: unknown) => names().countries.get(norm(name)) ?? null;
/** The towns of this name, the best first: written the same (Salé is not Sale), then the largest; or those of the country said after it ("Tripoli, Lebanon"). */
function townsOf(name: string): Town[] {
  const [first, ...rest] = name.split(/[,،(]/).map((x) => x.replace(/\)/g, "").trim());
  const all = names().towns.get(norm(first)) ?? [], c = rest.map(countryOf).find(Boolean);
  const of = c ? all.filter((t) => t[6] === c.id) : all;
  const same = (t: Town) => (/[^\x00-\x7f]/.test(first) && [t[0], t[1], t[2], ...t[3].split("|")].some((n) => n.toLowerCase() === first.toLowerCase()) ? 1 : 0);
  return [...of].sort((a, b) => same(b) - same(a) || b[7] * (b[8] ? 2 : 1) - a[7] * (a[8] ? 2 : 1));
}
/** A place the map does not know, asked to OpenStreetMap: its name only. */
async function online(name: string): Promise<[number, number] | null> {
  try {
    const { live_info } = await import("./webSites.ts") as any;
    const r = await live_info({ what: "place", query: name });
    const m = /\| (-?\d+(?:\.\d+)?), (-?\d+(?:\.\d+)?) \|/.exec(String(r?.text ?? ""));
    return m ? [Number(m[2]), Number(m[1])] : null;
  } catch {
    return null;
  }
}
const REGIONS: Record<string, number[]> = {
  world: [-170, -56, 180, 78], africa: [-18, -35, 52, 38], europe: [-11, 35, 42, 70], asia: [35, -10, 146, 55], "north america": [-140, 14, -55, 62], "south america": [-82, -55, -34, 13],
  oceania: [110, -47, 180, 0], "middle east": [25, 12, 63, 42], "north africa": [-17, 17, 37, 38], "west africa": [-18, 4, 16, 28], mediterranean: [-10, 28, 37, 47], "arab world": [-17, 5, 60, 38],
};
const REGION_NAMES: Array<[RegExp, string]> = [
  [/north africa|afrique du nord|maghreb|شمال افريقيا|مغارب|مغرب العربي/, "north africa"], [/west africa|afrique de l ?ouest|غرب افريقيا/, "west africa"], [/middle east|moyen orient|شرق الاوسط|اوسط/, "middle east"], [/arab|عربي/, "arab world"], [/mediterr|متوسط/, "mediterranean"],
  [/north america|amerique du nord|امريكا الشماليه/, "north america"], [/south america|latin|amerique du sud|امريكا الجنوبيه/, "south america"], [/africa|afrique|افريقيا/, "africa"], [/europe|اوروبا/, "europe"], [/asia|asie|اسيا/, "asia"], [/oceania|oceanie|اوقيانوسيا/, "oceania"], [/world|monde|globe|earth|عالم/, "world"],
];
const regionOf = (v: unknown) => { const n = norm(v); return n ? REGIONS[REGION_NAMES.find(([re]) => re.test(n))?.[1] ?? ""] : undefined; };
const many = (v: unknown): any[] => (Array.isArray(v) ? v : typeof v === "string" ? v.split(/\s*(?:->|→|=>|;|\n|\|)\s*/).flatMap((x, _i, all) => (all.length > 1 ? [x] : x.split(/\s*[,،]\s*/))) : v && typeof v === "object" ? [v] : []).filter((x) => x !== null && x !== undefined && String(x).trim());
const good = (x: number, y: number) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 85;

/** What the map scene shows, or null when nothing of it is known. `problems` tells what was left out. */
export async function mapScene(s: any, where: string, lang: Lang, problems: string[], points: (v: any) => Array<{ label: string; value: number }>): Promise<MapScene | null> {
  const o: MapScene = { points: [], route: false, countries: [], lang };
  const lost: string[] = [];
  const add = async (raw: any, value?: number) => {
    const given = raw && typeof raw === "object" ? raw : { name: String(raw) };
    let name = String(given.name ?? given.label ?? given.city ?? given.place ?? given.title ?? "").trim();
    let x = Number(given.lon ?? given.lng ?? given.longitude ?? NaN), y = Number(given.lat ?? given.latitude ?? NaN);
    const inName = /^(.*?)[\s:(,|]*(-?\d{1,2}\.\d+)\s*[,;| ]\s*(-?\d{1,3}\.\d+)\)?\s*$/.exec(name);
    if (inName) [name, y, x] = [inName[1].trim(), Number(inName[2]), Number(inName[3])];
    const shown = name.split(/[,،(]/)[0].trim(), land = countryOf(name), towns = townsOf(name), found = towns[0];
    // "تونس" and "Mexico" are a country and its capital; "Lebanon" is not the small town of that name.
    const town = found && (!land || found[8] || found[7] > 3e5) ? found : null, country = town ? null : land;
    // The model may invent coordinates: those of a known town are the map's own.
    if (town && !(good(x, y) && km([x, y], [town[4], town[5]]) < 80)) [x, y] = [town[4], town[5]];
    if (country && !good(x, y)) {
      o.countries.includes(country.id) || o.countries.push(country.id);
      // Alone, a country is shown whole: a point in its middle would bring the view inside its borders.
      if (alone && value === undefined) return;
      [x, y] = country.at;
    }
    if (!good(x, y) && name) [x, y] = (await online(name)) ?? [NaN, NaN];
    if (!good(x, y)) return void lost.push(name || JSON.stringify(raw).slice(0, 40));
    if (town && towns.length > 1) others.set(o.points.length, towns);
    o.points.push({ name: shown, x, y, ...(value === undefined ? {} : { value }) });
  };
  const others = new Map<number, Town[]>();
  /** Two towns of one name: the one near the other places, when the larger is on another side of the world. */
  const nearer = () => {
    if (o.points.length < 3) return;
    const mid = (k: "x" | "y") => o.points.map((p) => p[k]).sort((a, b) => a - b)[o.points.length >> 1], c: [number, number] = [mid("x"), mid("y")];
    for (const [i, towns] of others) {
      const d = (t: Town) => km([t[4], t[5]], c), best = [...towns].sort((a, b) => d(a) - d(b))[0];
      if (km([o.points[i].x, o.points[i].y], c) > 2500 && d(best) < 900) [o.points[i].x, o.points[i].y] = [best[4], best[5]];
    }
  };
  const alone = many(s.places ?? s.points ?? s.cities ?? s.stops ?? s.route_places).length === 1;
  for (const p of many(s.places ?? s.points ?? s.cities ?? s.stops ?? s.route_places).slice(0, 40)) await add(p);
  o.route = o.points.length > 1 && !/^(false|no|0)$/i.test(String(s.route ?? "false"));
  for (const c of many(s.countries ?? s.highlight).slice(0, 200)) {
    const k = countryOf(typeof c === "object" ? c.name ?? c.label ?? c.country : c);
    if (k) o.countries.includes(k.id) || o.countries.push(k.id);
    else if (regionOf(c)) o.view ??= regionOf(c);
    else lost.push(String(c?.name ?? c));
  }
  const data = points(s.data ?? s.values);
  if (data.length) {
    // Figures of countries colour them; those of towns make circles.
    const ofCountries = data.filter((d) => countryOf(d.label));
    if (ofCountries.length * 2 >= data.length) {
      o.values = Object.fromEntries(ofCountries.map((d) => [countryOf(d.label)!.id, d.value]));
      lost.push(...data.filter((d) => !countryOf(d.label)).map((d) => d.label));
    } else for (const d of data.slice(0, 40)) await add(d.label, d.value);
    if (s.unit) o.unit = String(s.unit).slice(0, 12);
  }
  nearer();
  if (s.layer) {
    let name = findLayer(s.layer);
    if (!name) try {
      const f = workPath(String(s.layer));
      if (fs.existsSync(f)) name = (await importLayer({ path: String(s.layer) })).layer.name;
    } catch (e: any) { problems.push(`${where}: ${String(e?.message ?? e).replace(/^ERROR:\s*/, "")}`); }
    if (!name) lost.push(`the layer ${s.layer}`);
    else {
      const l = readLayer(name), by = nameColumn(l), some = l.features.filter((f) => f.g);
      if (some.length > 1500) problems.push(`${where}: the first 1500 of ${some.length} places of ${name} are shown`);
      const thin = (r: number[][]) => { const step = Math.ceil(r.length / 400); return r.filter((_, i) => i % step === 0 || i === r.length - 1).map((p) => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5]); };
      o.shapes = some.slice(0, 1500).flatMap((f): NonNullable<MapScene["shapes"]> => {
        const g: any = f.g, n = String(f.p[by] ?? "").slice(0, 40), c = g.coordinates;
        if (/Point/.test(g.type)) return [{ kind: "point" as const, name: n, c: [g.type === "Point" ? [c] : c] }];
        if (/Line/.test(g.type)) return [{ kind: "line" as const, name: n, c: (g.type === "LineString" ? [c] : c).map(thin) }];
        return [{ kind: "area" as const, name: n, c: (g.type === "Polygon" ? c : c.flat()).map(thin) }];
      });
    }
  }
  if (s.area) {
    const k = regionOf(s.area) ? null : countryOf(s.area);
    o.view = regionOf(s.area) ?? k?.box ?? o.view;
    if (k && !o.countries.length && !o.values) o.countries.push(k.id);
    if (!o.view) lost.push(String(s.area));
  }
  if (lost.length) problems.push(`${where}: not found on the map, left out: ${lost.slice(0, 12).join(", ")} (give {name, lat, lon}, or the name in Latin letters with its country)`);
  const xs = o.points.map((p) => p.x), ys = o.points.map((p) => p.y);
  if (o.points.length > 1 && Math.max(...xs) - Math.min(...xs) < 0.15 && Math.max(...ys) - Math.min(...ys) < 0.15) problems.push(`${where}: these places are very close: this map has countries and towns, no streets`);
  return o.points.length || o.countries.length || o.values || o.shapes?.length || o.view ? o : null;
}
/** Seconds the map needs to show all of it. */
export const mapTime = (m: MapScene) => Math.min(26, 4.2 + (m.route ? (m.points.length - 1) * 1.25 : Math.min(m.points.length, 14) * 0.55) + (m.values ? 2 : Math.min(m.countries.length, 14) * 0.55) + (m.shapes ? 2 : 0));
export const langOf = (t: string): Lang => (/[\u0600-\u06ff]/.test(t) ? "ar" : /[éèàêçùâîô]|\b(le|la|les|des|du|une?|et|vers|dans|depuis|nos|notre|pays|villes?|voyage|carte|maroc|espagne|allemagne|italie|tunisie)\b/i.test(t) ? "fr" : "en");
