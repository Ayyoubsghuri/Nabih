/**
 * Makes data/map (the map of the videos) from Natural Earth (public domain, naturalearthdata.com) and, for the towns of
 * Morocco, the coordinates of GeoNames (CC BY 4.0). Run once, not part of the build:
 *   node scripts/build-map.mjs <folder>
 * The folder holds ne_10m_admin_0_countries_mar.json and places.json (ne_10m_populated_places) of
 * github.com/nvkelso/natural-earth-vector (geojson), and node_modules with mapshaper and all-the-cities.
 * The borders are those of Natural Earth's edition for Morocco.
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";

const dir = path.resolve(process.argv[2]);
const need = createRequire(path.join(dir, "x.js"));
const mapshaper = need("mapshaper");
const out = path.join(import.meta.dirname, "..", "data", "map");
const P = 200; // steps in one degree

const src = JSON.parse(fs.readFileSync(path.join(dir, "ne_10m_admin_0_countries_mar.json"), "utf-8"));
const shape = async (meters, small) => {
  const r = await mapshaper.applyCommands(`-i in.json -simplify visvalingam interval=${meters} keep-shapes -filter-islands min-area=${small}km2 keep-shapes -o out.json precision=${1 / P}`, { "in.json": JSON.stringify(src) });
  const m = new Map();
  for (const f of JSON.parse(r["out.json"]).features) m.set(f.properties.ADM0_A3, !f.geometry ? [] : f.geometry.type === "Polygon" ? f.geometry.coordinates : f.geometry.coordinates.flat());
  return m;
};
/** A ring as steps from point to point. */
const pack = (ring) => {
  const o = [];
  let [x, y] = [0, 0];
  for (const c of ring) {
    const [a, b] = [Math.round(c[0] * P), Math.round(c[1] * P)];
    if (o.length && a === x && b === y) continue;
    o.push(a - x, b - y);
    [x, y] = [a, b];
  }
  return o;
};
const area = (r) => {
  const k = Math.cos((r.reduce((n, p) => n + p[1], 0) / r.length) * (Math.PI / 180)), [ox, oy] = r[0];
  return Math.abs(r.reduce((n, p, i) => { const q = r[(i + 1) % r.length]; return n + (p[0] - ox) * (q[1] - oy) - (q[0] - ox) * (p[1] - oy); }, 0) * k) / 2;
};
/** Where a country is seen: its main land, without far islands. */
const boxOf = (rings) => {
  const top = Math.max(...rings.map(area));
  const b = [180, 90, -180, -90];
  for (const r of rings) if (area(r) >= top * 0.2) for (const [x, y] of r) (b[0] = Math.min(b[0], x)), (b[1] = Math.min(b[1], y)), (b[2] = Math.max(b[2], x)), (b[3] = Math.max(b[3], y));
  return b.map((v) => Math.round(v * 100) / 100);
};
const [hi, lo] = await Promise.all([shape(900, 8), shape(9000, 400)]);
const countries = [];
for (const { properties: p } of src.features) {
  if (p.ADM0_A3 === "ATA" || !hi.get(p.ADM0_A3)?.length) continue;
  countries.push({
    id: p.ADM0_A3, iso: [p.ISO_A3_EH, p.ISO_A2_EH].filter((x) => x && x !== "-99"), en: p.NAME_EN || p.NAME, fr: p.NAME_FR || p.NAME, ar: p.NAME_AR || p.NAME,
    also: [...new Set([p.NAME, p.NAME_LONG, p.ADMIN, p.FORMAL_EN, p.NAME_CIAWF, p.NAME_ES].filter(Boolean))], at: [p.LABEL_X, p.LABEL_Y].map((v) => Math.round(v * 100) / 100), box: boxOf(hi.get(p.ADM0_A3)),
    lo: (lo.get(p.ADM0_A3) ?? []).map(pack).filter((r) => r.length > 6), hi: hi.get(p.ADM0_A3).map(pack).filter((r) => r.length > 6),
  });
}
const towns = JSON.parse(fs.readFileSync(path.join(dir, "places.json"), "utf-8")).features.map(({ properties: p, geometry: g }) => [
  p.NAME_EN || p.NAME, p.NAME_FR || "", p.NAME_AR || "", [...new Set([p.NAME, p.NAMEASCII, p.NAME_ES, ...String(p.NAMEALT ?? "").split("|")])].filter((x) => x && x !== p.NAME_EN && x !== p.NAME_FR).join("|"),
  ...g.coordinates.map((v) => Math.round(v * 1000) / 1000), p.ADM0_A3 === "SAH" ? "MAR" : p.ADM0_A3, Math.max(0, p.POP_MAX), p.ADM0CAP ? 1 : 0,
]);
/** Towns of Morocco that Natural Earth does not have: name in GeoNames, other spellings, Arabic. */
const MORE = [["Tétouan", "Tetouan|Tetuan", "تطوان"], ["Nador", "", "الناظور"], ["Al Hoceïma", "Al Hoceima|El Hoceima", "الحسيمة"], ["Chefchaouen", "Chefchaouene|Chaouen", "شفشاون"], ["Essaouira", "Mogador", "الصويرة"], ["Ouarzazat", "Ouarzazate", "ورزازات"], ["Beni Mellal", "Béni Mellal", "بني ملال"], ["Khouribga", "", "خريبكة"], ["Khenifra", "Khénifra", "خنيفرة"], ["Ifrane", "", "إفران"], ["Azrou", "", "أزرو"], ["Midelt", "", "ميدلت"], ["Errachidia", "Er Rachidia", "الرشيدية"], ["Zagora", "", "زاكورة"], ["Tinghir", "Tineghir", "تنغير"], ["Taroudant", "Taroudannt", "تارودانت"], ["Berkane", "", "بركان"], ["Taourirt", "", "تاوريرت"], ["Guercif", "", "جرسيف"], ["Sefrou", "", "صفرو"], ["Mohammedia", "", "المحمدية"], ["Temara", "Témara", "تمارة"], ["Salé", "Sale", "سلا"], ["Khemisset", "Khémisset", "الخميسات"], ["Berrechid", "", "برشيد"], ["Azemmour", "", "أزمور"], ["Youssoufia", "", "اليوسفية"], ["Azilal", "", "أزيلال"], ["Asilah", "", "أصيلة"], ["Fnideq", "Fnidek|Castillejos", "الفنيدق"], ["Martil", "", "مرتيل"], ["Imzouren", "", "إمزورن"], ["Figuig", "Figuig (Centre)", "فجيج"], ["Jerada", "", "جرادة"], ["Boujdour", "Bojador", "بوجدور"], ["Tarfaya", "", "طرفاية"], ["Sidi Ifni", "", "سيدي إفني"], ["Tafraout", "Tafraoute", "تافراوت"], ["Inezgane", "", "إنزكان"], ["Sidi Bennour", "", "سيدي بنور"], ["Fkih Ben Salah", "Fquih Ben Salah|Fkih Ben Salah", "الفقيه بن صالح"], ["Sidi Kacem", "", "سيدي قاسم"], ["Sidi Slimane", "", "سيدي سليمان"], ["Taounate", "", "تاونات"], ["Boulmane", "Boulemane", "بولمان"], ["Merzouga", "", "مرزوكة"], ["Imilchil", "", "إملشيل"], ["Chichaoua", "", "شيشاوة"], ["Tata", "", "طاطا"], ["Guelmim", "Goulimine", "كلميم"]];
/** Not in GeoNames either. */
const HERE = { Boujdour: [-14.484, 26.126], "Sidi Kacem": [-5.707, 34.226], "Fkih Ben Salah": [-6.691, 32.502], Merzouga: [-4.012, 31.099], Boulmane: [-4.73, 33.363] };
const geo = need("all-the-cities").filter((c) => c.country === "MA" || c.country === "EH");
const missing = [];
for (const [name, also, ar] of MORE) {
  const names = [name, ...also.split("|")].filter(Boolean);
  const c = geo.filter((x) => names.some((n) => n.toLowerCase() === x.name.toLowerCase())).sort((a, b) => b.population - a.population)[0];
  const own = HERE[name];
  if (!c && !own) { missing.push(name); continue; }
  const [x, y] = (own ?? c.loc.coordinates).map((v) => Math.round(v * 1000) / 1000);
  if (towns.some((t) => t[6] === "MAR" && Math.hypot(t[4] - x, t[5] - y) < 0.025)) continue;
  towns.push([name === "Ouarzazat" ? "Ouarzazate" : name, "", ar, names.slice(1).join("|"), x, y, "MAR", c?.population ?? 0, 0]);
}
console.log("not in GeoNames:", missing.join(", ") || "none");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "countries.json"), JSON.stringify({ steps: P, countries }));
fs.writeFileSync(path.join(out, "towns.json"), `[\n${towns.map((t) => JSON.stringify(t)).join(",\n")}\n]\n`);
fs.writeFileSync(path.join(out, "SOURCES.txt"), `The map of Nabih's videos.

countries.json, towns.json: made with Natural Earth (naturalearthdata.com), which is in the public domain. The borders
are those of its edition for Morocco. Simplified and packed by scripts/build-map.mjs.

towns.json also has ${towns.length - 7342} towns of Morocco whose coordinates and population come, for nearly all, from GeoNames
(https://www.geonames.org), licence Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/).
`);
const n = (k) => countries.reduce((a, c) => a + c[k].reduce((b, r) => b + r.length / 2, 0), 0);
console.log(countries.length, "countries,", n("lo"), "points far,", n("hi"), "points near,", towns.length, "towns");
