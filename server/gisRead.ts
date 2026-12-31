/**
 * Reading the user's map data, whatever its format: CSV and other tables (with coordinates, an address on Google Maps,
 * or a WKT geometry), GeoJSON, TopoJSON, KML, KMZ, GPX, Shapefile (.zip or its parts),
 * GeoPackage. Nothing is trusted: sizes are limited, a bad line is left out and named, and the user's file is only read.
 */
import fs from "fs";
import path from "path";
import JSZip from "jszip";
import proj4 from "proj4";
import type { Cell } from "./files.ts";

export type XY = [number, number];
export type Geometry =
  | { type: "Point"; coordinates: XY }
  | { type: "MultiPoint"; coordinates: XY[] }
  | { type: "LineString"; coordinates: XY[] }
  | { type: "MultiLineString"; coordinates: XY[][] }
  | { type: "Polygon"; coordinates: XY[][] }
  | { type: "MultiPolygon"; coordinates: XY[][][] };
export interface Feature { g: Geometry | null; p: Record<string, Cell>; row?: number }
export interface Parsed { features: Feature[]; columns: string[]; crs: string; notes: string[]; bad: string[]; table: boolean }

export const GIS_EXT = [".geojson", ".kml", ".kmz", ".gpx", ".shp", ".gpkg", ".topojson"];
export const MAX_FEATURES = 100_000;
const MAX_POINTS = 3_000_000;
const MAX_FILE = 200e6;
export const MOROCCO = { w: -17.3, e: -0.9, s: 20.6, n: 36.1 };
const inside = (b: typeof MOROCCO, [x, y]: XY) => x >= b.w && x <= b.e && y >= b.s && y <= b.n;
const EMPTY = /^\s*(|-+|n\/?a|null|nan|none|néant|neant|\?|لا يوجد)\s*$/i;

// ------------------------------------------------------------------ projections
const clarke = "+a=6378249.2 +b=6356515 +towgs84=31,146,47,0,0,0,0 +units=m +no_defs";
const CRS: Array<{ id: string; name: string; re: RegExp; def: string }> = [
  { id: "EPSG:26191", name: "Merchich / Nord Maroc (Lambert zone 1)", re: /26191|nord ?maroc|(lambert|zone).{0,8}\b(1|i)\b|^merchich$|^lambert$/i, def: `+proj=lcc +lat_1=33.3 +lat_0=33.3 +lon_0=-5.4 +k_0=0.999625769 +x_0=500000 +y_0=300000 ${clarke}` },
  { id: "EPSG:26192", name: "Merchich / Sud Maroc (Lambert zone 2)", re: /26192|sud ?maroc|(lambert|zone).{0,8}\b(2|ii)\b/i, def: `+proj=lcc +lat_1=29.7 +lat_0=29.7 +lon_0=-5.4 +k_0=0.9996155960 +x_0=500000 +y_0=300000 ${clarke}` },
  { id: "EPSG:26194", name: "Merchich / Sahara Nord (Lambert zone 3)", re: /26194|(lambert|zone).{0,8}\b(3|iii)\b/i, def: `+proj=lcc +lat_1=26.1 +lat_0=26.1 +lon_0=-5.4 +k_0=0.999616304 +x_0=1200000 +y_0=400000 ${clarke}` },
  { id: "EPSG:26195", name: "Merchich / Sahara Sud (Lambert zone 4)", re: /26195|(lambert|zone).{0,8}\b(4|iv)\b/i, def: `+proj=lcc +lat_1=22.5 +lat_0=22.5 +lon_0=-5.4 +k_0=0.999616437 +x_0=1500000 +y_0=400000 ${clarke}` },
  { id: "EPSG:32629", name: "UTM 29N", re: /32629|utm.{0,6}29/i, def: "+proj=utm +zone=29 +datum=WGS84 +units=m +no_defs" },
  { id: "EPSG:32630", name: "UTM 30N", re: /32630|utm.{0,6}30/i, def: "+proj=utm +zone=30 +datum=WGS84 +units=m +no_defs" },
  { id: "EPSG:32628", name: "UTM 28N", re: /32628|utm.{0,6}28/i, def: "+proj=utm +zone=28 +datum=WGS84 +units=m +no_defs" },
  { id: "EPSG:3857", name: "Web Mercator", re: /3857|900913|mercator/i, def: "+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +no_defs" },
];
const WGS = /4326|wgs ?-?84|crs84|gps|lat.?lon/i;
type Way = { name: string; to: (p: XY) => XY | null; note?: string };
const degrees = ([x, y]: XY): XY | null => (Math.abs(x) <= 180 && Math.abs(y) <= 90 ? [x, y] : null);
const project = (def: string) => {
  const c = proj4(def, "+proj=longlat +datum=WGS84 +no_defs");
  return (p: XY): XY | null => {
    try {
      const r = c.forward([p[0], p[1]]) as XY;
      return Number.isFinite(r[0]) && Number.isFinite(r[1]) ? degrees([r[0], r[1]]) : null;
    } catch {
      return null;
    }
  };
};
let ways: Way[] | null = null;
const flip = (f: (p: XY) => XY | null) => (p: XY) => f([p[1], p[0]]);
const allWays = (): Way[] => (ways ??= [
  { name: "WGS 84 (degrees)", to: degrees },
  { name: "WGS 84 (degrees)", to: flip(degrees), note: "latitude and longitude were exchanged in the file: put back in order" },
  { name: "WGS 84 (degrees)", to: ([x, y]) => degrees([-x, y]), note: "the longitudes had no minus sign (west): added" },
  { name: "WGS 84 (degrees)", to: ([x, y]) => degrees([-y, x]), note: "latitude and longitude were exchanged and the longitudes had no minus sign (west): both corrected" },
  ...CRS.map((c) => ({ name: `${c.id} ${c.name}`, to: project(c.def) })),
  ...CRS.map((c) => ({ name: `${c.id} ${c.name}`, to: flip(project(c.def)), note: "X and Y were exchanged in the file: put back in order" })),
]);

/** How to read the coordinates of a file: what it says, or what puts its points in Morocco. */
function wayFor(points: XY[], said = ""): Way {
  if (said) {
    // The Moroccan grid as other programs write it has no shift to WGS 84: 150 m of error.
    if (/merchich/i.test(said) && /PROJCS|PROJCRS/i.test(said)) {
      const lat = Number(/latitude_of_origin"?\s*,\s*([\d.]+)|Latitude of (?:natural|false) origin"\s*,\s*([\d.]+)/i.exec(said)?.slice(1).find(Boolean));
      const own = CRS.find((c) => Math.abs(Number(/lat_0=([\d.]+)/.exec(c.def)?.[1]) - lat) < 0.3);
      if (own) return { name: `${own.id} ${own.name}`, to: project(own.def) };
    }
    if (/^\s*(GEOGCS|GEOGCRS)/i.test(said) || WGS.test(said.slice(0, 60))) said = "";
    else {
      const own = CRS.find((c) => c.re.test(said.slice(0, 200)));
      if (own) return { name: `${own.id} ${own.name}`, to: project(own.def) };
      if (/PROJCS|PROJCRS|\+proj/i.test(said)) {
        try {
          return { name: /"([^"]+)"/.exec(said)?.[1] ?? "projection of the file", to: project(said) };
        } catch { /* unknown to the library: guessed below */ }
      } else throw new Error(`coordinate system not known: ${said.slice(0, 60)}. Known: WGS84, ${CRS.map((c) => `${c.id} ${c.name}`).join(", ")}`);
    }
  }
  const step = Math.max(1, Math.floor(points.length / 400));
  const sample = points.filter((_, i) => i % step === 0);
  let best = allWays()[0], top = -1;
  const found: Array<[Way, number]> = [];
  for (const w of allWays()) {
    let n = 0;
    for (const p of sample) {
      const q = w.to(p);
      if (q) n += inside(MOROCCO, q) ? 1 : 0;
    }
    found.push([w, n]);
    if (n > top) (top = n), (best = w);
  }
  if (top > 0) {
    // Metres can be in Morocco in several systems: the first that fits is taken, and the others are said.
    const others = found.filter(([w, n]) => n === top && !w.note && w.name !== best.name && CRS.some((c) => w.name.startsWith(c.id))).map(([w]) => w.name);
    if (CRS.some((c) => best.name.startsWith(c.id)) && others.length) return { ...best, note: `the file does not say its coordinate system: read as ${best.name}, but it can also be ${others.join(" or ")}. Ask the user, and import again with crs if it is another one` };
    return best;
  }
  if (sample.every((p) => degrees(p))) return { ...allWays()[0], note: "these places are not in Morocco: check the coordinates" };
  throw new Error("the coordinates are not degrees and are in no system used in Morocco. Say which one with crs (WGS84, EPSG:26191 Lambert zone 1, EPSG:32629 UTM 29N…)");
}

// ------------------------------------------------------------------ geometries
/** The geometry with finite numbers only, closed rings, and no empty part; null when nothing is left. */
function clean(g: any, count: { n: number }): Geometry | null {
  const pt = (c: any): XY | null => {
    if (!Array.isArray(c)) return null;
    const [x, y] = [Number(c[0]), Number(c[1])];
    if (++count.n > MAX_POINTS) throw new Error(`more than ${MAX_POINTS / 1e6} million points: simplify the file first`);
    return Number.isFinite(x) && Number.isFinite(y) && c[0] !== null && c[1] !== null ? [x, y] : null;
  };
  const line = (l: any, min: number): XY[] | null => {
    const r = (Array.isArray(l) ? l : []).map(pt).filter((p): p is XY => p !== null);
    return r.length >= min ? r : null;
  };
  const ring = (l: any): XY[] | null => {
    const r = line(l, 3);
    if (!r) return null;
    const [a, b] = [r[0], r[r.length - 1]];
    if (a[0] !== b[0] || a[1] !== b[1]) r.push([a[0], a[1]]);
    return r.length >= 4 ? r : null;
  };
  const some = <T,>(l: any, f: (x: any) => T | null): T[] | null => {
    const r = (Array.isArray(l) ? l : []).map(f).filter((x): x is T => x !== null);
    return r.length ? r : null;
  };
  const poly = (l: any) => {
    const outer = ring(l?.[0]);
    return outer ? [outer, ...(l.slice(1).map(ring).filter(Boolean) as XY[][])] : null;
  };
  const make = (type: string, coordinates: any) => (coordinates ? ({ type, coordinates } as Geometry) : null);
  switch (g?.type) {
    case "Point": return make("Point", pt(g.coordinates));
    case "MultiPoint": return make("MultiPoint", line(g.coordinates, 1));
    case "LineString": return make("LineString", line(g.coordinates, 2));
    case "MultiLineString": return make("MultiLineString", some(g.coordinates, (l) => line(l, 2)));
    case "Polygon": return make("Polygon", poly(g.coordinates));
    case "MultiPolygon": return make("MultiPolygon", some(g.coordinates, poly));
    case "GeometryCollection": {
      // Its parts of the largest kind, together.
      const parts = (Array.isArray(g.geometries) ? g.geometries : []).map((x: any) => clean(x, count)).filter(Boolean) as Geometry[];
      const areas = parts.filter((p) => /Polygon/.test(p.type)), ls = parts.filter((p) => /Line/.test(p.type)), ps = parts.filter((p) => /Point/.test(p.type));
      if (areas.length) return { type: "MultiPolygon", coordinates: areas.flatMap((p) => (p.type === "Polygon" ? [p.coordinates] : (p.coordinates as XY[][][]))) };
      if (ls.length) return { type: "MultiLineString", coordinates: ls.flatMap((p) => (p.type === "LineString" ? [p.coordinates] : (p.coordinates as XY[][]))) };
      return ps.length > 1 ? { type: "MultiPoint", coordinates: ps.flatMap((p) => (p.type === "Point" ? [p.coordinates] : (p.coordinates as XY[]))) } : ps[0] ?? null;
    }
    default: return null;
  }
}
export function eachPoint(g: Geometry | null, f: (p: XY) => void) {
  const walk = (c: any) => (typeof c[0] === "number" ? f(c as XY) : c.forEach(walk));
  if (g) walk(g.coordinates);
}
const mapPoints = (g: Geometry, f: (p: XY) => XY | null): Geometry | null => {
  let lost = false;
  const walk = (c: any): any => {
    if (typeof c[0] !== "number") return c.map(walk);
    const q = f(c as XY);
    if (!q) lost = true;
    return q ? [Math.round(q[0] * 1e7) / 1e7, Math.round(q[1] * 1e7) / 1e7] : c;
  };
  const r = { type: g.type, coordinates: walk(g.coordinates) } as Geometry;
  return lost ? null : r;
};

/** "POINT(-7.9 32.2)", "SRID=4326;POLYGON((…))". */
function wkt(s: string): any {
  const m = /^\s*(?:SRID=\d+;)?\s*(MULTI)?(POINT|LINESTRING|POLYGON)\s*(?:Z|M|ZM)?\s*(\([\s\S]*\))\s*$/i.exec(s);
  if (!m) return null;
  const type = `${m[1] ? "Multi" : ""}${{ POINT: "Point", LINESTRING: "LineString", POLYGON: "Polygon" }[m[2].toUpperCase()]}`;
  try {
    const json = m[3].replace(/\(/g, "[").replace(/\)/g, "]").replace(/(-?[\d.]+(?:e-?\d+)?)\s+(-?[\d.]+(?:e-?\d+)?)(?:\s+-?[\d.]+(?:e-?\d+)?){0,2}/gi, "[$1,$2]");
    let c = JSON.parse(json);
    if (type === "Point") c = c[0];
    if (type === "MultiPoint") c = c.map((p: any) => (Array.isArray(p[0]) ? p[0] : p));
    return { type, coordinates: c };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ text and numbers
/** Text of a file: UTF-8, UTF-16, or the Windows alphabets (Arabic, Western). */
export function decode(b: Buffer, label = ""): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  const known = /1256|arabic/i.test(label) ? "windows-1256" : /1252|latin|8859-1\b/i.test(label) ? "windows-1252" : "";
  if (known) return new TextDecoder(known).decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b).replace(/^\uFEFF/, "");
  } catch {
    // French accents are few among Latin letters; Arabic words are long runs of high bytes.
    let runs = 0, high = 0;
    for (let i = 0, k = 0; i < Math.min(b.length, 200_000); i++) {
      if (b[i] >= 0x80) (high++, ++k === 3 && runs++);
      else k = 0;
    }
    return new TextDecoder(runs * 12 > high ? "windows-1256" : "windows-1252").decode(b);
  }
}
const DIGITS = /[\u0660-\u0669\u06f0-\u06f9]/g;
const latin = (s: string) => s.replace(DIGITS, (c) => String(c.charCodeAt(0) & 15)).replace(/\u066b/g, ".");
/** A coordinate: 34.02, "34,02", "34° 01' 10\" N", "6°50'W", "٣٤٫٠٢". */
export function coordinate(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = latin(String(v ?? "")).trim();
  if (EMPTY.test(s)) return null;
  const west = /[WwOo]\s*$|^\s*[WwOo]|(غ|غرب\p{L}*)\s*$|ouest|west/iu.test(s), south = /[Ss]\s*$|^\s*[Ss]|جنوب|sud|south/iu.test(s);
  s = s.replace(/(?<=\d)[\s\u00a0\u202f](?=\d{3}(\D|$))/g, "");
  const n = [...s.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => Number(m[0].replace(",", ".")));
  if (!n.length || n.length > 3 || /[a-z]{4,}/i.test(s.replace(/ouest|west|sud|south|nord|north|east/gi, ""))) return null;
  if (n.length > 1 && !/[°º'′"″:dm\s]/i.test(s)) return null;
  if (n.length > 1 && (n[1] >= 60 || (n[2] ?? 0) >= 60)) return null;
  const d = n[0] + (n[1] ?? 0) / 60 + (n[2] ?? 0) / 3600;
  return /^\s*-/.test(s) || west || south ? -d : d;
}
/** Both coordinates in one cell: "34.02, -6.84", "34,02 ; -6,84", a Google Maps address, WKT. The latitude comes first. */
function pairIn(v: unknown): XY | null {
  const s = latin(String(v ?? "")).trim();
  const url = /@(-?\d+\.\d+),(-?\d+\.\d+)|[?&](?:q|ll|query|center|destination)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)|!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)|mlat=(-?[\d.]+)&mlon=(-?[\d.]+)/i.exec(s);
  if (url) {
    const n = url.slice(1).filter((x) => x !== undefined).map(Number);
    return [n[1], n[0]];
  }
  if (/^https?:/i.test(s) || s.length > 80) return null;
  const parts = /[;|/]/.test(s) ? s.split(/\s*[;|/]\s*/) : /,\s/.test(s) ? s.split(/,\s+/) : (s.match(/,/g) ?? []).length === 1 ? s.split(",") : /[NSns]\s*,?\s*(?=\d)/.test(s) ? s.split(/(?<=[NSns])\s*,?\s*(?=\d)/) : s.split(/\s+/);
  if (parts.length !== 2) return null;
  const [a, b] = parts.map(coordinate);
  // "32,25" is one number, not two.
  if (a === null || b === null || (/^\d+,\d+$/.test(s) && !(a > 15 && b < 20 && /\.\d/.test(s)))) return null;
  return [b, a];
}
/** Text → number when it is written as one ("1 250,5", "12.5"); codes with a first 0 stay as they are. */
const plain = (v: string): Cell => {
  const s = latin(v).trim();
  if (EMPTY.test(s)) return null;
  const t = s.replace(/(?<=\d)[ \u00a0\u202f](?=\d{3}(\D|$))/g, "");
  if (/^[-+]?(0|[1-9]\d{0,14})([.,]\d+)?$/.test(t)) return Number(t.replace(",", "."));
  if (/^[-+]?[1-9]\d{0,2}(,\d{3}){2,}(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ""));
  return v.trim();
};

/** Rows of a CSV text, whatever its separator; quoted cells may hold lines. */
export function csvRows(text: string): string[][] {
  const head = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 12);
  if (/^sep=./i.test(head[0] ?? "")) text = text.slice(text.indexOf("\n") + 1), head.shift();
  const bare = head.map((l) => l.replace(/"[^"]*"/g, ""));
  const score = (c: string) => {
    const n = bare.map((l) => l.split(c).length - 1);
    return n[0] > 0 ? Math.min(...n) * 100 + n[0] : 0;
  };
  // A comma also writes decimals: it counts only when nothing else does.
  const sep = [";", "\t", "|"].sort((a, b) => score(b) - score(a)).find((c) => score(c) > 0) ?? ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) (quoted = true), (cell = "");
    else if (c === sep) row.push(cell), (cell = "");
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell), (cell = "");
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

// ------------------------------------------------------------------ tables
const LAT = /^(lat|latitude|lat[_ ]?(wgs|dd|deg|gps).*|gps[_ ]?lat.*|.*\blatitude\b.*|y|y[_ ]?(coord\w*|wgs\w*|gps|lambert|utm|m)?|coord\w*[_ ]?y|point_y|northing|(خط )?(ال)?عرض|إحداثيات? y)$/i;
const LON = /^(lon|lng|long|longitude|lon[_ ]?(wgs|dd|deg|gps).*|long?[_ ]?(wgs|dd|deg|gps).*|gps[_ ]?lon.*|.*\blongitude\b.*|x|x[_ ]?(coord\w*|wgs\w*|gps|lambert|utm|m)?|coord\w*[_ ]?x|point_x|easting|(خط )?(ال)?طول|إحداثيات? x)$/i;
const GEOM = /^(wkt|geom|geometry|the_geom|shape|geojson)$/i;

export interface TableHints { x?: string; y?: string; crs?: string }
/** The places of a table. Without coordinates, g = null. */
export function fromTable(columns: string[], rows: Record<string, Cell>[], h: TableHints, notes: string[], bad: string[]): Parsed {
  if (rows.length > MAX_FEATURES) throw new Error(`${rows.length} lines: the limit is ${MAX_FEATURES}. Filter the file first`);
  const find = (name: string | undefined) => {
    if (!name) return undefined;
    const c = columns.find((x) => x === name) ?? columns.find((x) => x.trim().toLowerCase() === name.trim().toLowerCase());
    if (!c) throw new Error(`column '${name}' not found. Columns: ${JSON.stringify(columns)}`);
    return c;
  };
  const filled = (c: string) => rows.filter((r) => !EMPTY.test(String(r[c] ?? "")));
  const some = (c: string, f: (v: Cell) => unknown) => {
    const v = filled(c).slice(0, 200);
    return v.length > 0 && v.filter((r) => f(r[c])).length >= v.length * 0.6;
  };
  let [x, y] = [find(h.x), find(h.y)];
  let read: ((r: Record<string, Cell>) => any) | null = null;
  let used: string[] = [];
  const pick = (a: string, b: string) => ((used = [a, b]), (read = (r) => {
    const [p, q] = [coordinate(r[a]), coordinate(r[b])];
    return p === null || q === null ? null : { type: "Point", coordinates: [p, q] };
  }));
  if (x && y) pick(x, y);
  else if (x || y) {
    const c = (x ?? y)!;
    (used = [c]), (read = (r) => { const p = pairIn(r[c]); return p && { type: "Point", coordinates: p }; });
  } else {
    const g = columns.find((c) => GEOM.test(c.trim()) && some(c, (v) => /^\s*(\{|SRID|POINT|MULTI|LINE|POLY)/i.test(String(v)))) ?? columns.find((c) => some(c, (v) => wkt(String(v ?? "")) !== null));
    x = columns.find((c) => LON.test(c.trim()) && some(c, (v) => coordinate(v) !== null));
    y = columns.find((c) => LAT.test(c.trim()) && some(c, (v) => coordinate(v) !== null));
    if (g) (used = [g]), (read = (r) => {
      const s = String(r[g] ?? "");
      try {
        return s.trim().startsWith("{") ? JSON.parse(s) : wkt(s);
      } catch {
        return null;
      }
    });
    else if (x && y) pick(x, y);
    else {
      const both = columns.find((c) => some(c, pairIn));
      if (both) (used = [both]), (read = (r) => { const p = pairIn(r[both]); return p && { type: "Point", coordinates: p }; });
      else {
        // Columns without a clear name: two of them that hold degrees with decimals, in Morocco.
        const nums = columns.filter((c) => some(c, (v) => /[.,]\d{3,}$/.test(String(v)) && coordinate(v) !== null)).slice(0, 14);
        // First the orders that need no correction.
        const degree = allWays().filter((w) => w.name.startsWith("WGS"));
        for (const ways of [degree.filter((w) => !w.note), degree]) for (const a of nums) for (const b of nums) {
          if (read || a === b) continue;
          const pts = rows.slice(0, 200).map((r) => [coordinate(r[a]), coordinate(r[b])]).filter((p): p is XY => p[0] !== null && p[1] !== null);
          if (pts.length < 2 && rows.length > 1) continue;
          if (ways.some((w) => pts.filter((p) => { const q = w.to(p); return q && inside(MOROCCO, q); }).length >= pts.length * 0.8)) {
            pick(a, b);
            notes.push(`the coordinates were recognised in the columns "${a}" and "${b}"`);
          }
        }
      }
    }
  }
  if (!read) return { features: rows.map((p, i) => ({ g: null, p, row: i + 2 })), columns, crs: "", notes, bad, table: true };
  const count = { n: 0 };
  const features = rows.map((p, i): Feature => {
    const g = clean(read!(p), count);
    return { g, p, row: i + 2 };
  });
  const gone = features.filter((f) => !f.g);
  for (const f of gone) bad.push(`line ${f.row}: no usable coordinates (${used.map((c) => String(f.p[c] ?? "empty")).join(" ; ").slice(0, 60) || "empty"})`);
  const kept = features.filter((f) => f.g);
  if (!kept.length) throw new Error(`no line has usable coordinates in ${used.map((c) => `"${c}"`).join(", ")}`);
  // What was used for the place is not a value of the place.
  const isGeom = used.length === 1 && GEOM.test(used[0].trim());
  for (const f of kept) if (isGeom) delete f.p[used[0]];
  return { ...place(kept, h.crs ?? "", notes, bad), columns: isGeom ? columns.filter((c) => c !== used[0]) : columns, table: true };
}

/** Coordinates → degrees; places far from the others are left out. */
function place(features: Feature[], said: string, notes: string[], bad: string[]): Omit<Parsed, "columns" | "table"> {
  const firsts: XY[] = [];
  for (const f of features) {
    let done = false;
    eachPoint(f.g, (p) => { if (!done && (p[0] || p[1])) (firsts.push(p), (done = true)); });
  }
  const w = wayFor(firsts, said);
  if (w.note) notes.push(w.note);
  const out: Feature[] = [];
  const where = (f: Feature, i: number) => (f.row ? `line ${f.row}` : `item ${i + 1}`);
  const flat: boolean[] = [];
  features.forEach((f, i) => {
    const g = f.g && mapPoints(f.g, w.to);
    let zero = true;
    eachPoint(f.g, (p) => { if (p[0] || p[1]) zero = false; });
    if (!g || zero) return void bad.push(`${where(f, i)}: ${zero ? "coordinates 0, 0" : "coordinates out of range"}`);
    out.push({ ...f, g });
    let inn = false;
    eachPoint(g, (p) => { inn ||= inside(MOROCCO, p); });
    flat.push(inn);
  });
  const n = flat.filter(Boolean).length;
  if (n && n < out.length && n >= out.length * 0.5) {
    out.forEach((f, i) => { if (!flat[i]) bad.push(`${where(f, i)}: outside Morocco`); });
    return { features: out.filter((_, i) => flat[i]), crs: w.name, notes, bad };
  }
  return { features: out, crs: w.name, notes, bad };
}

// ------------------------------------------------------------------ GeoJSON, TopoJSON
const value = (v: unknown): Cell => (v === null || v === undefined ? null : typeof v === "number" || typeof v === "boolean" ? v : typeof v === "object" ? JSON.stringify(v).slice(0, 500) : String(v).slice(0, 2000));
const props = (o: any): Record<string, Cell> => {
  const p: Record<string, Cell> = {};
  if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) if (!/^(__proto__|constructor|prototype)$/.test(k)) p[k.trim() || "col"] = value(v);
  return p;
};
function fromGeojson(j: any): { raw: Array<{ g: any; p: Record<string, Cell> }>; crs: string } {
  const crs = String(j?.crs?.properties?.name ?? "");
  const of = (o: any): Array<{ g: any; p: Record<string, Cell> }> => {
    if (!o || typeof o !== "object") return [];
    if (o.type === "FeatureCollection" || Array.isArray(o.features)) return (Array.isArray(o.features) ? o.features : []).flatMap(of);
    if (o.type === "Feature") return [{ g: o.geometry, p: { ...props(o.properties), ...(o.properties && "id" in o.properties ? {} : o.id !== undefined ? { id: value(o.id) } : {}) } }];
    // ESRI: {geometry: {x, y} | {rings} | {paths}, attributes}
    if (o.attributes && o.geometry) {
      const e = o.geometry;
      const g = e.rings ? { type: "MultiPolygon", coordinates: rings(e.rings) } : e.paths ? { type: "MultiLineString", coordinates: e.paths } : { type: "Point", coordinates: [e.x, e.y] };
      return [{ g, p: props(o.attributes) }];
    }
    return o.type && (o.coordinates || o.geometries) ? [{ g: o, p: {} }] : [];
  };
  if (j?.type === "Topology" && j.objects) {
    const t = j.transform;
    const arcs: XY[][] = (j.arcs ?? []).map((a: any[]) => {
      let [x, y] = [0, 0];
      return a.map((p) => (t ? ((x += p[0]), (y += p[1]), [x * t.scale[0] + t.translate[0], y * t.scale[1] + t.translate[1]] as XY) : (p as XY)));
    });
    const arc = (i: number) => (i < 0 ? arcs[~i].slice().reverse() : arcs[i]);
    const line = (l: number[]) => l.flatMap((i, k) => (k ? arc(i).slice(1) : arc(i)));
    const pt = (p: XY): XY => (t ? [p[0] * t.scale[0] + t.translate[0], p[1] * t.scale[1] + t.translate[1]] : p);
    const geo = (o: any): any => {
      if (o.type === "GeometryCollection") return null;
      const c = o.type === "Point" ? pt(o.coordinates) : o.type === "MultiPoint" ? o.coordinates.map(pt) : o.type === "LineString" ? line(o.arcs) : o.type === "MultiLineString" || o.type === "Polygon" ? o.arcs.map(line) : o.arcs.map((q: number[][]) => q.map(line));
      return { type: o.type, coordinates: c };
    };
    const raw = Object.values(j.objects).flatMap((o: any) => (o.type === "GeometryCollection" ? o.geometries : [o])).map((o: any) => ({ g: geo(o), p: props(o.properties) }));
    return { raw, crs: "" };
  }
  return { raw: Array.isArray(j) ? j.flatMap(of) : of(j), crs: /CRS84|4326/i.test(crs) ? "" : crs };
}

// ------------------------------------------------------------------ KML, GPX
const xmlText = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;")).replace(/<[^>]+>/g, " ")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(0x10ffff, Number(n)))).replace(/&amp;/g, "&")
  .replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim();
const tag = (s: string, name: string) => new RegExp(`<(?:\\w+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "i").exec(s)?.[1];
const tags = (s: string, name: string) => [...s.matchAll(new RegExp(`<(?:\\w+:)?${name}(?:\\s([^>]*))?>([\\s\\S]*?)</(?:\\w+:)?${name}>`, "gi"))].map((m) => ({ attr: m[1] ?? "", body: m[2] }));
const kmlLine = (s = "") => s.trim().split(/\s+/).map((c) => c.split(",").map(Number)).filter((c) => c.length >= 2);
function fromKml(x: string): Array<{ g: any; p: Record<string, Cell> }> {
  return tags(x.replace(/<!--[\s\S]*?-->/g, ""), "Placemark").map(({ body: b }) => {
    const p: Record<string, Cell> = {};
    const name = tag(b, "name");
    if (name) p.name = xmlText(name);
    for (const m of b.matchAll(/<Data\s+name="([^"]*)"[^>]*>([\s\S]*?)<\/Data>|<SimpleData\s+name="([^"]*)"[^>]*>([\s\S]*?)<\/SimpleData>/gi)) p[xmlText(m[1] ?? m[3])] = plain(xmlText(m[1] !== undefined ? tag(m[2], "value") ?? "" : m[4]));
    const d = tag(b, "description");
    if (d) {
      // Tables of attributes written in the description by other programs.
      const cells = [...d.matchAll(/<tr[^>]*>\s*<t[dh][^>]*>([\s\S]*?)<\/t[dh]>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi)];
      if (cells.length) for (const c of cells) p[xmlText(c[1]).slice(0, 60) || "col"] ??= plain(xmlText(c[2]));
      else p.description = xmlText(d).slice(0, 1000);
    }
    const gs: any[] = [
      ...tags(b, "Polygon").map((q) => ({ type: "Polygon", coordinates: [tag(q.body, "outerBoundaryIs") ?? "", ...tags(q.body, "innerBoundaryIs").map((r) => r.body)].map((r) => kmlLine(tag(r, "coordinates"))) })),
      ...tags(b, "LineString").map((q) => ({ type: "LineString", coordinates: kmlLine(tag(q.body, "coordinates")) })),
      ...tags(b, "Track").map((q) => ({ type: "LineString", coordinates: tags(q.body, "coord").map((c) => c.body.trim().split(/\s+/).map(Number)) })),
      ...tags(b, "Point").map((q) => ({ type: "Point", coordinates: kmlLine(tag(q.body, "coordinates"))[0] })),
    ];
    return { g: gs.length === 1 ? gs[0] : gs.length ? { type: "GeometryCollection", geometries: gs } : null, p };
  });
}
function fromGpx(x: string): Array<{ g: any; p: Record<string, Cell> }> {
  const at = (attr: string) => [Number(/lon="([^"]+)"/.exec(attr)?.[1]), Number(/lat="([^"]+)"/.exec(attr)?.[1])];
  const pts = (b: string, name: string) => [...b.matchAll(new RegExp(`<${name}\\s([^>]*?)/?>`, "gi"))].map((m) => at(m[1]));
  const info = (b: string): Record<string, Cell> => {
    const p: Record<string, Cell> = {};
    for (const k of ["name", "desc", "cmt", "type", "ele", "time"]) if (tag(b, k)) p[k] = plain(xmlText(tag(b, k)!));
    return p;
  };
  return [
    ...[...x.matchAll(/<wpt\s([^>]*?)(?:\/>|>([\s\S]*?)<\/wpt>)/gi)].map((m) => ({ g: { type: "Point", coordinates: at(m[1]) }, p: info(m[2] ?? "") })),
    ...tags(x, "trk").map((t) => ({ g: { type: "MultiLineString", coordinates: tags(t.body, "trkseg").map((q) => pts(q.body, "trkpt")) }, p: info(t.body.split(/<trkseg/i)[0]) })),
    ...tags(x, "rte").map((t) => ({ g: { type: "LineString", coordinates: pts(t.body, "rtept") }, p: info(t.body.split(/<rtept/i)[0]) })),
  ];
}

// ------------------------------------------------------------------ Shapefile, GeoPackage
const area = (r: XY[]) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const within = ([x, y]: XY, r: XY[]) => {
  let inn = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) inn = !inn;
  return inn;
};
/** Rings of a shapefile: clockwise = outline, the others are holes of the outline around them. */
function rings(all: XY[][]): XY[][][] {
  const ok = all.filter((r) => r.length >= 3);
  const outer = ok.filter((r) => area(r) <= 0), holes = ok.filter((r) => area(r) > 0);
  if (!outer.length) return ok.map((r) => [r]);
  const polys = outer.map((r) => [r]);
  for (const h of holes) {
    const around = polys.find((p) => within(h[0], p[0]));
    if (around) around.push(h);
    else polys.push([h]);
  }
  return polys;
}
function fromShp(b: Buffer, dbf: Buffer | null, cpg: string): Array<{ g: any; p: Record<string, Cell> }> {
  if (b.length < 100 || b.readInt32BE(0) !== 9994) throw new Error("the .shp file is damaged");
  const table = dbf ? dbfRows(dbf, cpg) : [];
  const out: Array<{ g: any; p: Record<string, Cell> }> = [];
  for (let at = 100, n = 0; at + 12 <= b.length; n++) {
    const len = b.readInt32BE(at + 4) * 2, s = at + 8;
    if (len < 4 || s + len > b.length) break;
    const t = b.readInt32LE(s) % 10;
    const pt = (o: number): XY => [b.readDoubleLE(o), b.readDoubleLE(o + 8)];
    let g: any = null;
    if (t === 1 && len >= 20) g = { type: "Point", coordinates: pt(s + 4) };
    else if (t === 8 && len >= 40) {
      const k = Math.min(b.readInt32LE(s + 36), (len - 40) / 16);
      g = { type: "MultiPoint", coordinates: Array.from({ length: k }, (_, i) => pt(s + 40 + i * 16)) };
    } else if ((t === 3 || t === 5) && len >= 44) {
      const parts = b.readInt32LE(s + 36), k = b.readInt32LE(s + 40), from = s + 44 + parts * 4;
      if (parts >= 0 && k >= 0 && from + k * 16 <= s + len) {
        const starts = Array.from({ length: parts }, (_, i) => b.readInt32LE(s + 44 + i * 4));
        const ls = starts.map((a, i) => Array.from({ length: Math.max(0, (starts[i + 1] ?? k) - a) }, (_, q) => pt(from + (a + q) * 16)));
        g = t === 3 ? { type: "MultiLineString", coordinates: ls } : { type: "MultiPolygon", coordinates: rings(ls) };
      }
    }
    out.push({ g, p: table[n] ?? {} });
    if (out.length > MAX_FEATURES) throw new Error(`more than ${MAX_FEATURES} shapes`);
    at = s + len;
  }
  return out;
}
function dbfRows(b: Buffer, cpg: string): Array<Record<string, Cell>> {
  if (b.length < 33) return [];
  const [n, head, size] = [b.readUInt32LE(4), b.readUInt16LE(8), b.readUInt16LE(10)];
  const lang = b[29];
  const label = cpg || (lang === 0x7e || lang === 0x7d ? "1256" : lang === 0x03 || lang === 0x57 ? "" : "");
  const cols: Array<{ name: string; type: string; at: number; len: number }> = [];
  for (let o = 32, at = 1; o + 32 <= head && b[o] !== 0x0d; o += 32) {
    const raw = b.subarray(o, o + 11);
    cols.push({ name: decode(raw.subarray(0, raw.indexOf(0) < 0 ? 11 : raw.indexOf(0)), label).trim() || `col_${cols.length + 1}`, type: String.fromCharCode(b[o + 11]), at, len: b[o + 16] });
    at += b[o + 16];
  }
  const rows: Array<Record<string, Cell>> = [];
  // The alphabet is judged on the whole table, not cell by cell.
  const text = /utf-?8|65001/i.test(label) ? (x: Buffer) => new TextDecoder("utf-8").decode(x) : (() => {
    const body = b.subarray(head);
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(body.subarray(0, Math.min(body.length, 4_000_000 - (4_000_000 % Math.max(1, size)))));
      return (x: Buffer) => new TextDecoder("utf-8").decode(x);
    } catch {
      const all = decode(body, label);
      const enc = /1256|arabic/i.test(label) || (!label && /[\u0620-\u064a]{3}/.test(all)) ? "windows-1256" : "windows-1252";
      return (x: Buffer) => new TextDecoder(enc).decode(x);
    }
  })();
  for (let i = 0; i < n && head + (i + 1) * size <= b.length + 1; i++) {
    const o = head + i * size;
    const p: Record<string, Cell> = {};
    for (const c of cols) {
      const s = text(b.subarray(o + c.at, o + c.at + c.len)).replace(/\0/g, "").trim();
      p[c.name] = !s || /^\*+$/.test(s) ? null : c.type === "N" || c.type === "F" ? (Number.isFinite(Number(s)) ? Number(s) : s) : c.type === "D" && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : c.type === "L" ? /[YyTt]/.test(s) : s;
    }
    rows.push(p);
  }
  return rows;
}
/** WKB geometry of a GeoPackage. */
function wkb(b: Buffer): any {
  let o = 0;
  const geo = (): any => {
    const le = b[o++] === 1;
    const int = () => { const v = le ? b.readUInt32LE(o) : b.readUInt32BE(o); o += 4; return v; };
    const dbl = () => { const v = le ? b.readDoubleLE(o) : b.readDoubleBE(o); o += 8; return v; };
    const code = int();
    const dims = 2 + (code & 0x80000000 || (code % 10000) / 1000 >= 1 && Math.floor((code % 10000) / 1000) !== 2 ? 1 : 0) + (Math.floor((code % 10000) / 1000) >= 2 || code & 0x40000000 ? 1 : 0);
    const t = (code & 0xffff) % 1000;
    const pt = (): XY => { const p: XY = [dbl(), dbl()]; for (let i = 2; i < dims; i++) dbl(); return p; };
    const many = <T,>(f: () => T): T[] => { const n = int(); if (n > MAX_POINTS) throw new Error("damaged geometry"); return Array.from({ length: n }, f); };
    if (t === 1) return { type: "Point", coordinates: pt() };
    if (t === 2) return { type: "LineString", coordinates: many(pt) };
    if (t === 3) return { type: "Polygon", coordinates: many(() => many(pt)) };
    if (t >= 4 && t <= 6) return { type: ["MultiPoint", "MultiLineString", "MultiPolygon"][t - 4], coordinates: many(geo).map((g) => g.coordinates) };
    if (t === 7) return { type: "GeometryCollection", geometries: many(geo) };
    return null;
  };
  return geo();
}
async function fromGpkg(file: string, want = ""): Promise<{ raw: Array<{ g: any; p: Record<string, Cell> }>; crs: string; others: string[] }> {
  let sqlite: any;
  // Node says on the screen that this part is new: of no use to the user.
  const warn = process.emitWarning;
  try {
    process.emitWarning = (() => {}) as typeof warn;
    sqlite = await import("node:sqlite");
  } catch {
    throw new Error("GeoPackage files need the Nabih desktop app. Export the layer as GeoJSON or a Shapefile");
  } finally {
    process.emitWarning = warn;
  }
  const db = new sqlite.DatabaseSync(file, { readOnly: true });
  try {
    const list = db.prepare("SELECT c.table_name AS t, g.column_name AS g, g.srs_id AS s FROM gpkg_contents c JOIN gpkg_geometry_columns g ON g.table_name = c.table_name").all() as any[];
    const l = list.find((x) => x.t === want) ?? list[0];
    if (!l) throw new Error("this GeoPackage has no map layer");
    const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
    const srs = db.prepare("SELECT organization_coordsys_id AS id, definition AS d FROM gpkg_spatial_ref_sys WHERE srs_id = ?").get(l.s) as any;
    const raw = (db.prepare(`SELECT * FROM ${q(l.t)} LIMIT ${MAX_FEATURES + 1}`).all() as any[]).map((r) => {
      const b = r[l.g] ? Buffer.from(r[l.g]) : null;
      const { [l.g]: _g, ...rest } = r;
      for (const k of Object.keys(rest)) if (typeof rest[k] === "bigint") rest[k] = Number(rest[k]);
      let g: any = null;
      try {
        if (b && b[0] === 0x47 && b[1] === 0x50) g = wkb(b.subarray(8 + [0, 32, 48, 48, 64][(b[3] >> 1) & 7]));
      } catch { /* a damaged shape is counted below */ }
      return { g, p: props(rest) };
    });
    return { raw, crs: Number(srs?.id) === 4326 ? "" : /merchich/i.test(srs?.d ?? "") || !srs ? String(srs?.d ?? "") : `EPSG:${srs.id} ${srs.d ?? ""}`, others: list.map((x) => x.t).filter((t) => t !== l.t) };
  } finally {
    db.close();
  }
}

// ------------------------------------------------------------------ any file
const UNSAFE = 400e6;
async function zipOf(b: Buffer) {
  const z = await JSZip.loadAsync(b);
  const files = Object.values(z.files).filter((f) => !f.dir && !/(^|\/)(__MACOSX|\.)/.test(f.name));
  // A small zip can hold a very large file.
  if (files.reduce((n, f) => n + (Number((f as any)._data?.uncompressedSize) || 0), 0) > UNSAFE) throw new Error("the zip is too large once opened (400 MB at most)");
  return files;
}

/** Reads `file`; `loadTable` reads Excel, Word and PDF tables. */
export async function readGis(file: string, h: TableHints & { layer?: string }, loadTable: () => Promise<{ columns: string[]; rows: Record<string, Cell>[] }>): Promise<Parsed> {
  const size = fs.statSync(file).size;
  if (!size) throw new Error("the file is empty");
  if (size > MAX_FILE) throw new Error(`the file is ${Math.round(size / 1e6)} MB: the limit is ${MAX_FILE / 1e6} MB`);
  let ext = path.extname(file).toLowerCase();
  const notes: string[] = [], bad: string[] = [];
  let raw: Array<{ g: any; p: Record<string, Cell> }> = [], crs = "";
  const json = (t: string) => {
    let j: any;
    try {
      j = JSON.parse(t.replace(/^\uFEFF/, ""));
    } catch (e: any) {
      throw new Error(`this file is not valid JSON (${String(e?.message ?? e).slice(0, 90)})`);
    }
    // A list of objects is a table.
    if (Array.isArray(j) && j.length && j.every((r) => r && typeof r === "object" && !r.type && !r.geometry)) return { table: j.map(props) };
    return fromGeojson(j);
  };
  const csv = (t: string): Parsed => {
    const rows = csvRows(t);
    // A title above the table: the header is the first line as wide as the others.
    const wide = rows.slice(0, 30).map((r) => r.filter((c) => c.trim()).length).sort((a, b) => b - a)[Math.floor(Math.min(rows.length, 30) / 3)] ?? 0;
    const at = Math.max(0, rows.findIndex((r) => r.filter((c) => c.trim()).length >= Math.max(1, wide * 0.7)));
    const seen = new Map<string, number>();
    const columns = (rows[at] ?? []).map((c, i) => {
      const n = c.trim() || `col_${i + 1}`, k = (seen.get(n) ?? 0) + 1;
      seen.set(n, k);
      return k > 1 ? `${n}_${k}` : n;
    });
    if (rows.length - at < 2) throw new Error("the table has no line under its header");
    if (columns.length && columns.every((c) => coordinate(c) !== null)) throw new Error("the first line must hold the names of the columns (name, latitude, longitude…)");
    const long = rows.slice(at + 1).filter((r) => r.length > columns.length && r.slice(columns.length).some((c) => c.trim())).length;
    if (long) notes.push(`${long} line(s) have more cells than the header: a comma may be used both as separator and as decimal mark. Use ; between the columns if values look wrong`);
    const r = fromTable(columns, rows.slice(at + 1).map((r) => Object.fromEntries(columns.map((c, i) => [c, (r[i] ?? "").trim() || null]))), h, notes, bad);
    // Lines are counted as in the file.
    for (const f of r.features) for (const c of r.columns) if (typeof f.p[c] === "string") f.p[c] = plain(f.p[c] as string);
    return r;
  };
  if (ext === ".zip" || ext === ".kmz") {
    let files: Awaited<ReturnType<typeof zipOf>>;
    try {
      files = await zipOf(fs.readFileSync(file));
    } catch (e: any) {
      throw new Error(/too large/.test(e?.message) ? e.message : "the zip cannot be opened: it is damaged or has a password");
    }
    const find = (re: RegExp) => files.filter((f) => re.test(f.name));
    const shp = find(/\.shp$/i);
    const one = shp.find((f) => h.layer && f.name.toLowerCase().includes(h.layer.toLowerCase())) ?? shp[0] ?? find(/\.kml$/i)[0] ?? find(/\.(geo|topo)?json$/i)[0] ?? find(/\.gpx$/i)[0] ?? find(/\.(csv|tsv|txt)$/i)[0];
    if (!one) throw new Error(`no map data in the zip (it holds ${files.slice(0, 6).map((f) => path.basename(f.name)).join(", ") || "nothing"})`);
    if (shp.length > 1) notes.push(`the zip holds ${shp.length} layers; "${path.basename(one.name)}" was read. Others: ${shp.filter((f) => f !== one).slice(0, 8).map((f) => path.basename(f.name)).join(", ")} (say which with source_layer)`);
    ext = path.extname(one.name).toLowerCase();
    const get = async (f?: (typeof files)[number]) => (f ? Buffer.from(await f.async("uint8array")) : null);
    const mate = (e: string) => files.find((f) => f.name.toLowerCase() === one.name.toLowerCase().replace(/\.shp$/, e));
    const b = (await get(one))!;
    if (ext === ".shp") {
      raw = fromShp(b, await get(mate(".dbf")), (await get(mate(".cpg")))?.toString("latin1") ?? "");
      crs = (await get(mate(".prj")))?.toString("utf-8") ?? "";
      if (!mate(".dbf")) notes.push("the .dbf file is missing: the shapes have no information");
    } else if (ext === ".kml") raw = fromKml(decode(b));
    else if (ext === ".gpx") raw = fromGpx(decode(b));
    else if (/json$/.test(ext)) {
      const r = json(decode(b));
      if ("table" in r) return fromTable([...new Set(r.table!.flatMap(Object.keys))], r.table!, h, notes, bad);
      ({ raw, crs } = r);
    } else return csv(decode(b));
  } else if (ext === ".shp") {
    const mate = (e: string) => {
      const p = file.replace(/\.shp$/i, e);
      return fs.existsSync(p) ? fs.readFileSync(p) : fs.existsSync(p.toUpperCase()) ? fs.readFileSync(p.toUpperCase()) : null;
    };
    raw = fromShp(fs.readFileSync(file), mate(".dbf"), mate(".cpg")?.toString("latin1") ?? "");
    crs = mate(".prj")?.toString("utf-8") ?? "";
    if (!mate(".dbf")) notes.push("only the .shp was given: without its .dbf the shapes have no name and no values. Give the whole Shapefile (a .zip with .shp, .dbf, .prj)");
  } else if (/^\.(dbf|prj|shx|cpg)$/.test(ext)) throw new Error("this is one part of a Shapefile. Give the .zip with all its parts (.shp, .dbf, .prj)");
  else if (ext === ".kml") raw = fromKml(decode(fs.readFileSync(file)));
  else if (ext === ".gpx") raw = fromGpx(decode(fs.readFileSync(file)));
  else if (ext === ".gpkg") {
    const r = await fromGpkg(file, h.layer);
    ({ raw, crs } = r);
    if (r.others.length) notes.push(`other layers of this file: ${r.others.slice(0, 8).join(", ")} (say which with source_layer)`);
  } else if (/json$/.test(ext)) {
    const r = json(decode(fs.readFileSync(file)));
    if ("table" in r) return fromTable([...new Set(r.table!.flatMap(Object.keys))], r.table!, h, notes, bad);
    ({ raw, crs } = r);
  } else if (/^\.(csv|tsv|txt)$/.test(ext)) return csv(decode(fs.readFileSync(file)));
  else {
    const t = await loadTable();
    return fromTable(t.columns, t.rows, h, notes, bad);
  }
  if (!raw.length) throw new Error("no place was found in this file");
  if (raw.length > MAX_FEATURES) throw new Error(`more than ${MAX_FEATURES} items: filter the file first`);
  const count = { n: 0 };
  const features: Feature[] = [];
  raw.forEach((r, i) => {
    const g = clean(r.g, count);
    if (g) features.push({ g, p: r.p });
    else bad.push(`item ${i + 1}: no usable shape${r.p.name ? ` (${String(r.p.name).slice(0, 30)})` : ""}`);
  });
  if (!features.length) {
    // Shapes without coordinates: their data only.
    if (raw.some((r) => Object.keys(r.p).length)) return { features: raw.map((r) => ({ g: null, p: r.p })), columns: [...new Set(raw.flatMap((r) => Object.keys(r.p)))], crs: "", notes, bad: [], table: true };
    throw new Error("no item of this file has a usable shape");
  }
  return { ...place(features, h.crs || crs, notes, bad), columns: [...new Set(features.flatMap((f) => Object.keys(f.p)))], table: false };
}
