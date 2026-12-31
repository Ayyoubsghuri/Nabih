/**
 * The map data the user gives Nabih, kept for later: each layer is one file in the state folder (.nabih/gis). A layer
 * is checked before it is saved, written whole or not at all, and the version it replaces is kept, so nothing the model
 * does can lose data. The user's own files are never changed.
 */
import fs from "fs";
import path from "path";
import { isMine } from "./ownFiles.ts";
import { UPLOADS, OUT, STATE, rel, safeName, workPath } from "./config.ts";
import { upTo } from "./room.ts";
import { Cell, ToolOutput, aggregate, loadFrame, normValue, saveExcel, toNum } from "./files.ts";
import { GIS_EXT, Geometry, MOROCCO, TableHints, XY, coordinate, csvRows, decode, eachPoint, readGis } from "./gisRead.ts";

export interface GisFeature { g: Geometry | null; p: Record<string, Cell> }
export type LayerKind = "points" | "lines" | "areas";
export interface Layer {
  name: string; kind: LayerKind; columns: string[]; features: GisFeature[];
  source: string; crs: string; notes: string[]; created: string; updated: string;
}
const DIR = path.join(STATE, "gis");
const OLD = path.join(DIR, "old");
const KEEP = 5;
const fileOf = (name: string) => path.join(DIR, `${safeName(name).slice(0, 80)}.json`);
const err = (e: any) => String(e?.message ?? e).replace(/^ERROR:\s*/, "");

// ------------------------------------------------------------------ places
/** A point that stands for a shape: the point itself, the middle of a line, the centre of the largest area. */
export function middle(g: Geometry): XY {
  if (g.type === "Point") return g.coordinates;
  if (g.type === "MultiPoint") return g.coordinates[0];
  if (g.type === "LineString" || g.type === "MultiLineString") {
    const l: XY[] = g.type === "LineString" ? g.coordinates : g.coordinates.reduce((a, b) => (b.length > a.length ? b : a));
    return l[Math.floor(l.length / 2)];
  }
  const rings = g.type === "Polygon" ? [g.coordinates[0]] : g.coordinates.map((p) => p[0]);
  let best: XY = rings[0][0], top = -1;
  for (const r of rings) {
    // From its first point: the areas are small and the coordinates are not.
    const [ox, oy] = r[0];
    let [a, x, y] = [0, 0, 0];
    for (let i = 0; i < r.length - 1; i++) {
      const [px, py, qx, qy] = [r[i][0] - ox, r[i][1] - oy, r[i + 1][0] - ox, r[i + 1][1] - oy];
      const k = px * qy - qx * py;
      (a += k), (x += (px + qx) * k), (y += (py + qy) * k);
    }
    if (Math.abs(a) > top && a) (top = Math.abs(a)), (best = [ox + x / (3 * a), oy + y / (3 * a)]);
  }
  return best;
}
export const km = (a: XY, b: XY) => {
  const r = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[0] - a[0]) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const NAME_COL = /^(name|nom|libell[ée]\w*|title|titre|d[ée]signation|label|toponyme?|(ال)?[إا]سم.*|تسمية|العنوان)$/i;
/** The column that names the places. */
export function nameColumn(l: Layer): string {
  const by = l.columns.find((c) => NAME_COL.test(c.trim())) ?? l.columns.find((c) => /name|nom\b|nom_|libell|اسم|إسم|تسمية/i.test(c));
  if (by) return by;
  // The first column of short texts that are nearly all different.
  return l.columns.find((c) => {
    const v = l.features.slice(0, 300).map((f) => f.p[c]).filter((x) => typeof x === "string" && x.trim()) as string[];
    return v.length >= Math.min(300, l.features.length) * 0.7 && new Set(v).size > v.length * 0.8 && v.every((x) => x.length < 80);
  }) ?? "";
}
export const isNumeric = (l: Layer, c: string) => {
  const v = l.features.map((f) => f.p[c]).filter((x) => x !== null && x !== undefined && x !== "");
  return v.length > 0 && v.filter((x) => toNum(x) !== null).length >= v.length * 0.9;
};

// ------------------------------------------------------------------ the library
export function layerNames(): string[] {
  try {
    return fs.readdirSync(DIR).filter((f) => f.endsWith(".json") && isMine(path.join(DIR, f))).map((f) => ({ f, t: fs.statSync(path.join(DIR, f)).mtimeMs })).sort((a, b) => b.t - a.t).map((x) => x.f.replace(/\.json$/, ""));
  } catch {
    return [];
  }
}
/** The layer with this name, or the closest one; "" gives the last one saved. */
export function findLayer(name: unknown): string | null {
  const all = layerNames();
  const q = normValue(String(name ?? "").replace(/^.*[\\/]/, "").replace(/\.(json|geojson|csv|xlsx?|kml|kmz|gpx|zip|shp|gpkg)$/i, "").replace(/[_-]+/g, " "));
  if (!q) return all[0] ?? null;
  const n = (s: string) => normValue(s.replace(/[_-]+/g, " "));
  return all.find((x) => n(x) === q) ?? all.find((x) => n(x).includes(q)) ?? all.find((x) => q.includes(n(x)) && n(x).length > 2) ?? null;
}
const cache = new Map<string, { at: number; l: Layer }>();
export function readLayer(name: string): Layer {
  const p = fileOf(name);
  const at = fs.statSync(p).mtimeMs;
  const hit = cache.get(p);
  if (hit?.at === at) return structuredClone(hit.l);
  let l: Layer;
  try {
    l = JSON.parse(fs.readFileSync(p, "utf-8"));
    if (!Array.isArray(l.features) || !Array.isArray(l.columns)) throw new Error("");
  } catch {
    throw new Error(`the saved layer "${name}" is damaged. Use gis_layers action "restore" for its last good version, or import the file again`);
  }
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  cache.set(p, { at, l });
  return structuredClone(l);
}
export function needLayer(name: unknown): Layer {
  const n = findLayer(name);
  if (!n) throw new Error(layerNames().length ? `no saved layer "${name}". Saved: ${layerNames().slice(0, 20).join(", ")}` : "no GIS layer is saved yet. Import a file with gis_import");
  return readLayer(n);
}
const oldOnes = (name: string) => {
  try {
    const base = path.basename(fileOf(name), ".json");
    return fs.readdirSync(OLD).filter((f) => f.startsWith(`${base}~`) && /~\d+\.json$/.test(f) && f.slice(base.length + 1).indexOf("~") < 0).sort((a, b) => Number(/~(\d+)/.exec(b)![1]) - Number(/~(\d+)/.exec(a)![1])).map((f) => path.join(OLD, f));
  } catch {
    return [];
  }
};
/** The present version goes with the old ones; only the last few are kept. */
function setAside(name: string) {
  const p = fileOf(name);
  if (!fs.existsSync(p)) return false;
  fs.mkdirSync(OLD, { recursive: true });
  fs.copyFileSync(p, path.join(OLD, `${path.basename(p, ".json")}~${Date.now()}.json`));
  for (const f of oldOnes(name).slice(KEEP)) fs.rmSync(f, { force: true });
  return true;
}
function saveLayer(l: Layer) {
  fs.mkdirSync(DIR, { recursive: true });
  const p = fileOf(l.name);
  const kept = setAside(l.name);
  // Written beside, then put in place at once: a power cut never leaves half a file.
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(l));
  fs.renameSync(tmp, p);
  cache.delete(p);
  return kept;
}
/** One line per layer for the instructions of the model. */
export function layersPrompt(): string {
  const names = layerNames();
  if (!names.length) return "";
  const lines = names.slice(0, upTo(12, 100)).map((n) => {
    try {
      const l = readLayer(n);
      return `- "${n}": ${l.features.length} ${l.kind}; columns ${l.columns.slice(0, upTo(8, 200)).join(", ")}`;
    } catch {
      return `- "${n}": damaged (gis_layers restore)`;
    }
  });
  return `GIS layers saved on this computer (use them by name with gis_query and gis_edit; never import them again):\n${lines.join("\n")}${names.length > upTo(12, 100) ? `\n… ${names.length} in all (gis_layers)` : ""}`;
}

function kindOf(features: GisFeature[]): LayerKind {
  const n = { points: 0, lines: 0, areas: 0 };
  for (const f of features) if (f.g) n[/Polygon/.test(f.g.type) ? "areas" : /Line/.test(f.g.type) ? "lines" : "points"]++;
  const top = (Object.entries(n) as Array<[LayerKind, number]>).sort((a, b) => b[1] - a[1])[0];
  return top[0];
}
const show = (v: Cell | undefined) => (typeof v === "number" ? v.toLocaleString("en-US", { maximumFractionDigits: 4 }) : String(v ?? ""));
export function describeLayer(l: Layer, rows = 3): string {
  const cols = l.columns.slice(0, upTo(30, 500)).map((c) => {
    const v = l.features.map((f) => f.p[c]).filter((x) => x !== null && x !== undefined && x !== "");
    if (!v.length) return `${c} (empty)`;
    if (isNumeric(l, c)) {
      const n = v.map(toNum).filter((x): x is number => x !== null);
      return `${c} (number, ${show(n.reduce((a, b) => Math.min(a, b)))} to ${show(n.reduce((a, b) => Math.max(a, b)))})`;
    }
    const d = [...new Set(v.map(String))];
    return `${c} (text${d.length <= 8 ? `: ${d.map((x) => x.slice(0, 30)).join(" | ")}` : `, ${d.length} different`})`;
  });
  return [
    `Layer "${l.name}": ${l.features.length} ${l.kind}.${l.crs ? ` Coordinates read as ${l.crs}.` : ""}`,
    `Columns: ${cols.join("; ")}${l.columns.length > upTo(30, 500) ? `; … ${l.columns.length} in all` : ""}.`,
    ...(rows ? [`First ones: ${JSON.stringify(l.features.slice(0, rows).map((f) => Object.fromEntries(Object.entries(f.p).slice(0, upTo(8, 500)).map(([k, v]) => [k, typeof v === "string" ? v.slice(0, upTo(60, 5000)) : v]))))}`] : []),
  ].join("\n");
}

/** The file, also when only its name is given: the models often leave the folder out. */
function placeFile(x: string): string {
  const p = workPath(x);
  if (fs.existsSync(p) || /[\\/]/.test(x)) return p;
  return [UPLOADS, OUT].map((d) => path.join(d, x)).find((q) => fs.existsSync(q)) ?? p;
}
export interface ImportArgs { path?: string; name?: string; x_column?: string; y_column?: string; crs?: string; sheet?: string; source_layer?: string }
/** Reads, checks and keeps a file. */
export async function importLayer(a: ImportArgs): Promise<{ layer: Layer; text: string }> {
  if (!a.path) throw new Error("say which file: path");
  const p = placeFile(a.path);
  if (!fs.existsSync(p)) throw new Error(`file not found: ${a.path}. Use list_files`);
  if (fs.statSync(p).isDirectory()) throw new Error("this is a folder: give one file");
  const hints: TableHints & { layer?: string } = { x: a.x_column, y: a.y_column, crs: a.crs, layer: a.source_layer };
  const r = await readGis(p, hints, async () => {
    let file = rel(p);
    if (/\.(docx|pdf)$/i.test(file)) file = await (await import("./tables.ts")).asTable(file);
    return loadFrame(file, a.sheet ?? "");
  });
  const notes = r.notes;
  const features: GisFeature[] = r.features.filter((f) => f.g).map((f) => ({ g: f.g, p: f.p }));
  if (!features.length) throw new Error(`no coordinates were found. Columns: ${JSON.stringify(r.columns.slice(0, 30))}. Say which columns hold them: x_column (longitude) and y_column (latitude)`);
  const base = safeName(a.name || path.parse(p).name.replace(/[_-]+/g, " ")).slice(0, 60);
  let name = base;
  const now = new Date().toISOString();
  let created = now;
  if (fs.existsSync(fileOf(name))) {
    let same = Boolean(a.name);
    try {
      const old = readLayer(name);
      same ||= old.source === rel(p);
      if (same) created = old.created;
    } catch { /* damaged: replaced */ same = true; }
    // Another file with the same name does not replace what is saved.
    if (!same) for (let i = 2; fs.existsSync(fileOf(name)); i++) name = `${base} ${i}`;
  }
  const columns = r.columns.filter((c) => features.some((f) => f.p[c] !== undefined && f.p[c] !== null && f.p[c] !== ""));
  const layer: Layer = { name, kind: kindOf(features), columns, features, source: rel(p), crs: r.crs, notes, created, updated: now };
  const kept = saveLayer(layer);
  const bad = r.bad.length ? `NOT kept, ${r.bad.length} of ${r.bad.length + features.length}: ${r.bad.slice(0, upTo(6, 1000)).join("; ")}${r.bad.length > upTo(6, 1000) ? "; …" : ""}. Tell the user.` : "Every line was kept.";
  return {
    layer,
    text: [
      `Checked and saved for good: ${describeLayer(layer)}`,
      ...notes.map((n) => `NOTE: ${n}.`),
      bad,
      ...(kept ? ["The version it replaces is kept (gis_layers, action restore)."] : []),
      `The user's file is unchanged. Next: gis_query (questions), gis_edit (changes), gis_layers (export), with layer "${name}".`,
    ].join("\n"),
  };
}

const guard = async (f: () => Promise<ToolOutput> | ToolOutput): Promise<ToolOutput> => {
  try {
    return await f();
  } catch (e) {
    return { text: `ERROR: ${err(e)}` };
  }
};
export const gis_import = (a: ImportArgs) => guard(async () => ({ text: (await importLayer(a)).text }));

// ------------------------------------------------------------------ choosing features
export interface Where { column?: string; value?: unknown; operator?: string; near?: unknown; radius_km?: number }
const colOf = (l: Layer, c: unknown) => {
  const s = String(c ?? "");
  const hit = l.columns.find((x) => x === s) ?? l.columns.find((x) => normValue(x) === normValue(s));
  if (!hit) throw new Error(`the layer has no column "${s}". Columns: ${l.columns.join(", ")}`);
  return hit;
};
export { colOf };
/** Where "near" is: "lat, lon", or a place of the layer. */
function placeOf(l: Layer, near: unknown): { at: XY; name: string } {
  const s = String(near ?? "").trim();
  const n = s.match(/-?\d+(?:\.\d+)?/g);
  if (n?.length === 2 && !/\p{L}{3}/u.test(s)) {
    const [a, b] = n.map(Number);
    const p: XY = Math.abs(a) > 20 && Math.abs(b) < 20 ? [b, a] : [a, b];
    return { at: p, name: s };
  }
  const col = nameColumn(l);
  const f = col ? l.features.find((x) => x.g && normValue(x.p[col]) === normValue(s)) ?? l.features.find((x) => x.g && normValue(x.p[col]).includes(normValue(s))) : undefined;
  if (f) return { at: middle(f.g!), name: String(f.p[col]) };
  throw new Error(`the place "${s}" is not known: give "latitude, longitude", or a place of the layer`);
}
export function pick(l: Layer, w: Where): { list: Array<{ f: GisFeature; i: number; d?: number }>; said: string[] } {
  const said: string[] = [];
  let list: Array<{ f: GisFeature; i: number; d?: number }> = l.features.map((f, i) => ({ f, i }));
  if (w.column && w.value !== undefined && w.value !== null && w.value !== "") {
    const c = colOf(l, w.column), v = w.value, n = toNum(v as Cell), op = String(w.operator || "=").toLowerCase();
    const q = normValue(v);
    const test: Record<string, (x: Cell) => boolean> = {
      "=": (x) => (n !== null && toNum(x) !== null ? toNum(x) === n : normValue(x) === q),
      "!=": (x) => normValue(x) !== q && !(n !== null && toNum(x) === n),
      ">": (x) => toNum(x) !== null && toNum(x)! > (n ?? NaN), ">=": (x) => toNum(x) !== null && toNum(x)! >= (n ?? NaN),
      "<": (x) => toNum(x) !== null && toNum(x)! < (n ?? NaN), "<=": (x) => toNum(x) !== null && toNum(x)! <= (n ?? NaN),
      contains: (x) => normValue(x).includes(q),
    };
    const f = test[op] ?? test["="];
    let r = list.filter((x) => f(x.f.p[c] ?? null));
    if (!r.length && op === "=" && n === null && q.length > 2) r = list.filter((x) => test.contains(x.f.p[c] ?? null));
    list = r;
    said.push(`${c} ${op} ${v}`);
  }
  if (w.near) {
    const p = placeOf(l, w.near);
    for (const x of list) if (x.f.g) {
      let d = Infinity;
      eachPoint(x.f.g, (q) => { d = Math.min(d, km(p.at, q)); });
      x.d = d;
    }
    list = list.filter((x) => x.d !== undefined).sort((a, b) => a.d! - b.d!);
    const r = Number(w.radius_km);
    if (r > 0) list = list.filter((x) => x.d! <= r);
    said.push(r > 0 ? `at most ${r} km from ${p.name}` : `nearest to ${p.name}`);
  }
  return { list, said };
}
/** Totals of a layer for each value of a column. */
export function totals(l: Layer, by: string, value = "", op = "", list?: GisFeature[]): Array<{ key: string; label: string; n: number; value: number }> {
  const groups = new Map<string, GisFeature[]>();
  const col = colOf(l, by);
  for (const f of list ?? l.features) {
    const k = String(f.p[col] ?? "");
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(f);
  }
  const v = value ? colOf(l, value) : "";
  return [...groups].map(([key, fs]) => {
    const n = v ? fs.map((f) => toNum(f.p[v] ?? null)).filter((x): x is number => x !== null) : [];
    return { key, label: key || "(فارغ)", n: fs.length, value: v ? (n.length ? aggregate(n, op || "sum") : 0) : fs.length };
  }).sort((a, b) => b.value - a.value);
}

export const gis_query = (a: Record<string, any>) => guard(() => {
  const l = needLayer(a.layer);
  const { list, said } = pick(l, a);
  const what = `Layer "${l.name}"${said.length ? ` (${said.join("; ")})` : ""}`;
  if (!list.length) return { text: `${what}: 0 of ${l.features.length}. ${a.column ? `Values of "${colOf(l, a.column)}": ${[...new Set(l.features.map((f) => String(f.p[colOf(l, a.column)] ?? "")))].slice(0, upTo(15, 2000)).join(" | ")}.` : ""}` };
  let columns: string[], rows: Array<Record<string, Cell>>;
  if (a.by) {
    const v = a.value_column ? colOf(l, a.value_column) : "";
    const t = totals(l, String(a.by), v, a.operation, list.map((x) => x.f));
    const key = colOf(l, a.by);
    const val = v ? `${v} (${a.operation || "sum"})` : "";
    columns = [key, "العدد", ...(val ? [val] : [])];
    rows = t.map((x) => ({ [key]: x.label, العدد: x.n, ...(val ? { [val]: Math.round(x.value * 100) / 100 } : {}) }));
  } else {
    columns = [...l.columns, ...(a.near ? ["المسافة (كلم)"] : []), ...["latitude", "longitude"].filter((c) => !l.columns.some((x) => x.toLowerCase() === c))];
    rows = list.map(({ f, d }) => {
      const m = f.g ? middle(f.g) : null;
      return { ...f.p, ...(d !== undefined ? { "المسافة (كلم)": Math.round(d * 100) / 100 } : {}), ...(m ? { latitude: Math.round(m[1] * 1e6) / 1e6, longitude: Math.round(m[0] * 1e6) / 1e6 } : {}) };
    });
  }
  const links: string[] = [];
  if (a.output) links.push(saveExcel(`${safeName(String(a.output)).replace(/\.(xlsx?|csv)$/i, "")}.xlsx`, columns, rows, "GIS"));
  const most = Math.min(rows.length, upTo(a.by ? 40 : 25, 5000)), wide = upTo(14, 500);
  const short = (r: Record<string, Cell>) => columns.slice(0, wide).map((c) => (typeof r[c] === "string" ? (r[c] as string).slice(0, upTo(60, 5000)) : r[c] ?? "")).join(" | ");
  return {
    text: `${what}: ${a.by ? `${rows.length} group(s), ${list.length} in all` : `${list.length} of ${l.features.length}`}.\n${columns.slice(0, wide).join(" | ")}\n${rows.slice(0, most).map(short).join("\n")}${rows.length > most ? `\n… ${rows.length - most} more (give output to save all in Excel)` : ""}${links.length ? `\nSaved in Excel: ${rel(links[0])}` : ""}`,
    ...(links.length ? { links } : {}),
  };
});

// ------------------------------------------------------------------ changing
export const gis_edit = (a: Record<string, any>) => guard(() => {
  const action = String(a.action || (a.places ? "add" : a.set ? "set" : "")).toLowerCase();
  // A new layer can be typed by hand.
  const found = findLayer(a.layer);
  const exact = found && normValue(found) === normValue(String(a.layer ?? ""));
  const l: Layer = action === "add" && a.layer && !exact ? { name: safeName(a.layer).slice(0, 60), kind: "points", columns: [], features: [], source: "typed in the chat", crs: "WGS 84 (degrees)", notes: [], created: new Date().toISOString(), updated: "" } : needLayer(a.layer);
  const what: string[] = [];
  if (action === "add") {
    const places = (Array.isArray(a.places) ? a.places : [a.places]).filter((x: any) => x && typeof x === "object");
    if (!places.length) throw new Error('give places: [{"name": "…", "lat": 34.02, "lon": -6.83, …}]');
    const bad: string[] = [];
    for (const [i, raw] of places.entries()) {
      const p: Record<string, any> = { ...raw };
      const take = (...k: string[]) => { for (const x of k) if (p[x] !== undefined) { const v = p[x]; delete p[x]; return v; } return undefined; };
      const [y, x] = [coordinate(take("lat", "latitude", "y")), coordinate(take("lon", "lng", "long", "longitude", "x"))];
      let at: XY | null = x !== null && y !== null ? [x, y] : null;
      // Morocco is west and north: the usual slips are put right.
      if (at && at[0] > 15 && at[1] < 15) at = [at[1], at[0]];
      if (at && at[0] > 0 && at[0] >= -MOROCCO.e && at[0] <= -MOROCCO.w && at[1] > 20) at = [-at[0], at[1]];
      if (!at) { bad.push(`place ${i + 1}${p.name ? ` (${p.name})` : ""}: no coordinates`); continue; }
      if (Math.abs(at[0]) > 180 || Math.abs(at[1]) > 90) { bad.push(`place ${i + 1}: coordinates out of range`); continue; }
      const clean: Record<string, Cell> = Object.fromEntries(Object.entries(p).filter(([k]) => !/^(__proto__|constructor|prototype)$/.test(k)).map(([k, v]) => [k, v === null || typeof v === "number" || typeof v === "boolean" ? v : typeof v === "object" ? JSON.stringify(v) : String(v)]));
      l.features.push({ g: { type: "Point", coordinates: at }, p: clean });
      for (const k of Object.keys(clean)) if (!l.columns.includes(k)) l.columns.push(k);
      what.push(String(clean.name ?? clean["الاسم"] ?? `place ${i + 1}`));
    }
    if (!what.length) throw new Error(bad.join("; "));
    if (bad.length) what.push(`NOT added: ${bad.join("; ")}`);
  } else if (action === "set" || action === "delete") {
    if (!a.column && !a.near) throw new Error('say which places: column + value (e.g. column "name", value "…")');
    const { list, said } = pick(l, a);
    if (!list.length) throw new Error(`no place matches ${said.join("; ")}: nothing was changed`);
    if (list.length === l.features.length && action === "delete") throw new Error("this would delete every place: delete the layer itself with gis_layers if the user wants that");
    if (action === "delete") {
      const gone = new Set(list.map((x) => x.i));
      l.features = l.features.filter((_, i) => !gone.has(i));
      what.push(`${list.length} deleted (${said.join("; ")})`);
    } else {
      const set = a.set && typeof a.set === "object" ? Object.entries(a.set as Record<string, any>) : [];
      if (!set.length) throw new Error('give set: {"column": new value}');
      for (const [k, v] of set) {
        const c = l.columns.find((x) => normValue(x) === normValue(k)) ?? k;
        if (/^(__proto__|constructor|prototype)$/.test(c)) continue;
        if (!l.columns.includes(c)) l.columns.push(c);
        for (const { f } of list) f.p[c] = v === null || typeof v === "number" || typeof v === "boolean" ? v : String(v);
      }
      what.push(`${list.length} changed (${said.join("; ")}): ${set.map(([k, v]) => `${k} = ${v}`).join(", ")}`);
    }
  } else throw new Error('action must be "add", "set" or "delete"');
  l.updated = new Date().toISOString();
  l.kind = kindOf(l.features);
  const kept = saveLayer(l);
  return { text: `Layer "${l.name}" ${kept ? "changed" : "created"}: ${what.join(", ")}.\n${describeLayer(l, 0)}\n${kept ? 'The version before is kept: gis_layers, action "restore", takes it back.' : ""}`.trim() };
});

// ------------------------------------------------------------------ managing
const xml = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
function kml(l: Layer): string {
  const line = (r: XY[]) => r.map((p) => p.join(",")).join(" ");
  const poly = (r: XY[][]) => `<Polygon>${r.map((x, i) => `<${i ? "inner" : "outer"}BoundaryIs><LinearRing><coordinates>${line(x)}</coordinates></LinearRing></${i ? "inner" : "outer"}BoundaryIs>`).join("")}</Polygon>`;
  const geo = (g: Geometry): string => g.type === "Point" ? `<Point><coordinates>${g.coordinates.join(",")}</coordinates></Point>` : g.type === "LineString" ? `<LineString><coordinates>${line(g.coordinates)}</coordinates></LineString>` : g.type === "Polygon" ? poly(g.coordinates)
    : `<MultiGeometry>${g.type === "MultiPoint" ? g.coordinates.map((p) => `<Point><coordinates>${p.join(",")}</coordinates></Point>`).join("") : g.type === "MultiLineString" ? g.coordinates.map((r) => `<LineString><coordinates>${line(r)}</coordinates></LineString>`).join("") : g.coordinates.map(poly).join("")}</MultiGeometry>`;
  const n = nameColumn(l);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${xml(l.name)}</name>\n${l.features.map((f) => `<Placemark><name>${xml(f.p[n] ?? "")}</name><ExtendedData>${l.columns.map((c) => `<Data name="${xml(c)}"><value>${xml(f.p[c])}</value></Data>`).join("")}</ExtendedData>${f.g ? geo(f.g) : ""}</Placemark>`).join("\n")}\n</Document></kml>`;
}
export const gis_layers = (a: Record<string, any>) => guard(() => {
  const action = String(a.action || (a.layer ? "show" : "list")).toLowerCase();
  if (action === "list") {
    const n = layerNames();
    if (!n.length) return { text: "No GIS layer is saved yet. The user can give a CSV, Excel, GeoJSON, KML/KMZ, GPX, Shapefile (.zip) or GeoPackage: import it with gis_import." };
    return { text: `${n.length} saved layer(s):\n${n.map((x) => {
      try {
        const l = readLayer(x);
        return `- "${x}": ${l.features.length} ${l.kind}, from ${l.source}, ${l.updated.slice(0, 10)}; columns ${l.columns.slice(0, 8).join(", ")}`;
      } catch {
        return `- "${x}": damaged${oldOnes(x).length ? ' (action "restore" takes the last good version)' : ""}`;
      }
    }).join("\n")}` };
  }
  if (action === "restore") {
    // A deleted layer is not in the list any more, but its last version is.
    const asked = String(a.layer ?? "");
    const gone = fs.existsSync(OLD) ? [...new Set(fs.readdirSync(OLD).map((f) => f.replace(/~\d+\.json$/, "")))] : [];
    const name = findLayer(asked) && (!asked || normValue(findLayer(asked)) === normValue(asked)) ? findLayer(asked)! : gone.find((x) => normValue(x) === normValue(asked)) ?? gone.find((x) => asked && normValue(x).includes(normValue(asked))) ?? findLayer(asked) ?? "";
    for (const f of name ? oldOnes(name) : []) {
      try {
        const l = JSON.parse(fs.readFileSync(f, "utf-8")) as Layer;
        if (!Array.isArray(l.features)) continue;
        // Taken out first: undoing twice goes back to what was there.
        fs.rmSync(f, { force: true });
        l.updated = new Date().toISOString();
        saveLayer(l);
        return { text: `Layer "${l.name}" is back to its earlier version.\n${describeLayer(l, 0)}` };
      } catch { /* the one before */ }
    }
    throw new Error(`no earlier version of "${asked || name}"`);
  }
  const l0 = findLayer(a.layer);
  if (action === "delete" && !a.layer) throw new Error("say which layer to delete");
  if (!l0) throw new Error(layerNames().length ? `no saved layer "${a.layer}". Saved: ${layerNames().join(", ")}` : "no GIS layer is saved yet");
  if (action === "delete") {
    if (normValue(l0) !== normValue(String(a.layer))) throw new Error(`no layer is named exactly "${a.layer}". Did the user mean "${l0}"? Nothing was deleted`);
    setAside(l0);
    fs.rmSync(fileOf(l0), { force: true });
    return { text: `Layer "${l0}" deleted. It can be taken back with action "restore".` };
  }
  const l = readLayer(l0);
  if (action === "rename") {
    const to = safeName(a.to).slice(0, 60);
    if (!a.to || !to) throw new Error("give the new name in `to`");
    if (fs.existsSync(fileOf(to)) && fileOf(to).toLowerCase() !== fileOf(l0).toLowerCase()) throw new Error(`a layer "${to}" exists already`);
    setAside(l0);
    fs.rmSync(fileOf(l0), { force: true });
    saveLayer({ ...l, name: to });
    return { text: `Layer "${l0}" is now "${to}".` };
  }
  if (action === "export") {
    const to = String(a.to || "geojson").toLowerCase().replace(/^\./, "").replace("excel", "xlsx");
    fs.mkdirSync(OUT, { recursive: true });
    const out = path.join(OUT, `${safeName(l.name)}.${to}`);
    if (to === "xlsx" || to === "csv") {
      const cols = [...l.columns, ...["latitude", "longitude"].filter((c) => !l.columns.includes(c))];
      const rows = l.features.map((f) => {
        const m = f.g ? middle(f.g) : null;
        return { ...(m ? { latitude: m[1], longitude: m[0] } : {}), ...f.p } as Record<string, Cell>;
      });
      if (to === "xlsx") saveExcel(out, cols, rows, "GIS");
      else fs.writeFileSync(out, `\uFEFF${[cols, ...rows.map((r) => cols.map((c) => r[c]))].map((r) => r.map((v) => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\r\n")}`);
    } else if (to === "kml") fs.writeFileSync(out, kml(l));
    else if (to === "geojson") fs.writeFileSync(out, JSON.stringify({ type: "FeatureCollection", features: l.features.map((f) => ({ type: "Feature", properties: f.p, geometry: f.g })) }));
    else throw new Error("export to geojson, csv, xlsx or kml");
    return { text: `Layer "${l.name}" exported: ${rel(out)} (${l.features.length} ${l.kind}).`, links: [out] };
  }
  if (action !== "show") throw new Error("action must be list, show, rename, export, delete or restore");
  return { text: `${describeLayer(l, 5)}\nFrom ${l.source}, saved ${l.created.slice(0, 10)}, changed ${l.updated.slice(0, 10)}. ${oldOnes(l0).length} earlier version(s) kept.` };
});

/** What the model reads about an uploaded map file; null when the file is an ordinary one. */
export async function describeGis(p: string): Promise<string | null> {
  const ext = path.extname(p).toLowerCase();
  const r = rel(p);
  const how = `import it with gis_import (path "${r}"): it is checked and kept; then gis_query`;
  if ([...GIS_EXT, ".zip"].includes(ext) || (ext === ".json" && /"(FeatureCollection|Topology)"|"geometry"/.test(fs.readFileSync(p, "utf-8").slice(0, 4000)))) {
    try {
      const x = await readGis(p, {}, async () => ({ columns: [], rows: [] }));
      return `[ملف خرائط مرفق / attached MAP DATA (GIS): "${r}" — ${x.features.length} places, columns: ${x.columns.slice(0, upTo(15, 500)).join(", ")}. To use it: ${how}]`;
    } catch (e) {
      return ext === ".json" || ext === ".zip" ? null : `[ملف مرفق / attached file: "${r}" — map data that could not be read: ${err(e)}]`;
    }
  }
  return null;
}
/** A table that holds coordinates: said to the model beside its columns. */
export async function coordinatesIn(p: string): Promise<string> {
  try {
    if (fs.statSync(p).size > 30e6) return "";
    const x = await readGis(p, {}, async () => loadFrame(rel(p)));
    return x.features.some((f) => f.g) ? ` It holds coordinates (${x.features.filter((f) => f.g).length} places on the map): to keep them or search near a place, gis_import first, then gis_query.` : "";
  } catch {
    return "";
  }
}
/** The files with places that the request names (or the only one there is, when it speaks of "the file"). */
export async function placesNamed(question: string, all: string[]): Promise<string[]> {
  const q = question.normalize("NFC").toLowerCase();
  const out: string[] = [];
  for (const p of all) {
    const ext = path.extname(p).toLowerCase(), base = path.basename(p).normalize("NFC").toLowerCase();
    if (!q.includes(base) || out.length >= 4) continue;
    if ([...GIS_EXT, ".zip"].includes(ext)) { if (/attached MAP DATA \(/.test(String(await describeGis(p)))) out.push(p); }
    else if (/^\.(csv|tsv|txt|xlsx?|xlsm|ods|json)$/.test(ext) && (await coordinatesIn(p))) out.push(p);
  }
  return out;
}
export { csvRows, decode };
