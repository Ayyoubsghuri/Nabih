/**
 * A PowerPoint file as it looks: every slide drawn in HTML from the file itself (theme, layouts, shapes, pictures,
 * texts, tables, charts), for the side panel and for the PDF. No other program is needed. The file is data: all its
 * texts are escaped, its colours, fonts and sizes are checked, its links and scripts are ignored.
 */
import fs from "fs";
import path from "path";
import JSZip from "jszip";
import { DOMParser } from "@xmldom/xmldom";

type El = any;
const PX = 9525;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const kids = (e: El | null | undefined): El[] => {
  const out: El[] = [];
  for (let n = e?.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) out.push(n);
  return out;
};
const kid = (e: El | null | undefined, ...names: string[]): El | null => {
  for (const n of names) e = e ? kids(e).find((x) => x.localName === n) ?? null : null;
  return e ?? null;
};
const all = (e: El | null | undefined, name: string): El[] => (e ? Array.from(e.getElementsByTagNameNS("*", name)) : []);
const at = (e: El | null | undefined, n: string): string => (e?.hasAttribute?.(n) ? e.getAttribute(n) : "") ?? "";
const num = (e: El | null | undefined, n: string, d = 0) => { const v = at(e, n), x = v === "" ? NaN : Number(v); return Number.isFinite(x) ? x : d; };
const r2 = (n: number) => Math.round(n * 100) / 100;

interface Part { file: string; xml: El; rels: Map<string, { type: string; file: string }>; }
interface Page { slide: Part; layout: Part | null; master: Part | null; colors: Record<string, string>; map: Record<string, string>; fonts: { major: string; minor: string } }
interface Color { hex: string; a: number }

const NAMED: Record<string, string> = { black: "000000", white: "FFFFFF", red: "FF0000", green: "008000", blue: "0000FF", yellow: "FFFF00", gray: "808080", grey: "808080", orange: "FFA500", navy: "000080", silver: "C0C0C0" };
const rgb = (h: string) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
const hexOf = (c: number[]) => c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, "0")).join("");
function hsl([r, g, b]: number[]): number[] {
  [r, g, b] = [r / 255, g / 255, b / 255];
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function unhsl([h, s, l]: number[]): number[] {
  const f = (n: number) => { const k = (n + h * 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
const light = (q: number) => (q / 255 <= 0.04045 ? q / 255 / 12.92 : ((q / 255 + 0.055) / 1.055) ** 2.4);
const dim = (l: number) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);
/** The colour an element holds (its first child is srgbClr, schemeClr…). */
function color(e: El | null, pg: Page, own = ""): Color | null {
  const c = kids(e).find((x) => /Clr$/.test(x.localName));
  if (!c) return null;
  const v = at(c, "val");
  let hex = c.localName === "srgbClr" ? v : c.localName === "sysClr" ? at(c, "lastClr") || (v === "window" ? "FFFFFF" : "000000") : c.localName === "prstClr" ? NAMED[v.toLowerCase()] ?? "808080"
    : c.localName === "schemeClr" ? (v === "phClr" ? own : pg.colors[pg.map[v] ?? v]) ?? "" : "";
  if (!/^[0-9a-f]{6}$/i.test(hex)) hex = "000000";
  let x = rgb(hex), a = 1;
  for (const m of kids(c)) {
    const k = num(m, "val", 100000) / 100000;
    if (m.localName === "alpha") a = k;
    // As PowerPoint does it: on the light itself, not on the numbers of the colour.
    else if (m.localName === "tint") x = x.map((q) => dim(1 - (1 - light(q)) * k));
    else if (m.localName === "shade") x = x.map((q) => dim(light(q) * k));
    else if (/^(lum|sat|hue)(Mod|Off)$/.test(m.localName)) {
      const t = hsl(x), i = { hue: 0, sat: 1, lum: 2 }[m.localName.slice(0, 3) as "hue"], by = m.localName === "hueOff" ? num(m, "val") / 21600000 : k;
      t[i] = Math.min(1, Math.max(0, m.localName.endsWith("Mod") ? t[i] * by : t[i] + by));
      x = unhsl(t);
    }
  }
  return { hex: hexOf(x), a };
}
const css = (c: Color) => (c.a >= 1 ? `#${c.hex}` : `rgba(${rgb(c.hex).join(",")},${r2(c.a)})`);

export interface Deck { width: number; height: number; slides: string[]; /** The number that each slide keeps for ever in the file. */ ids: string[]; /** Its colours: background, main colour, words. */ looks: Array<{ back?: string; accent?: string; ink?: string }> }

/** The slides of a file, each one a piece of HTML of `width` × `height` pixels. `picture` gives the address of a picture. */
export async function deckOf(file: string, picture: (data: Buffer, ext: string) => string): Promise<Deck> {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const parse = (s: string) => new DOMParser({ errorHandler: () => {} } as any).parseFromString(s, "text/xml").documentElement as El;
  const parts = new Map<string, Part | null>();
  const part = async (name: string): Promise<Part | null> => {
    if (parts.has(name)) return parts.get(name)!;
    const s = await zip.file(name)?.async("string");
    let p: Part | null = null;
    if (s) {
      const rels = new Map<string, { type: string; file: string }>();
      const r = await zip.file(`${path.posix.dirname(name)}/_rels/${path.posix.basename(name)}.rels`)?.async("string");
      if (r) for (const x of all(parse(r), "Relationship")) if (at(x, "TargetMode") !== "External") {
        const t = at(x, "Target");
        rels.set(at(x, "Id"), { type: at(x, "Type").replace(/^.*\//, ""), file: t.startsWith("/") ? t.slice(1) : path.posix.normalize(`${path.posix.dirname(name)}/${t}`) });
      }
      p = { file: name, xml: parse(s), rels };
    }
    parts.set(name, p);
    return p;
  };
  const byType = (p: Part | null, type: string) => (p ? [...p.rels.values()].find((r) => r.type === type)?.file : undefined);
  const pres = await part("ppt/presentation.xml");
  if (!pres) throw new Error("this is not a PowerPoint file");
  const size = kid(pres.xml, "sldSz");
  const W = num(size, "cx", 12192000) / PX, H = num(size, "cy", 6858000) / PX;

  const pics = new Map<string, string>();
  const src = async (p: Part, id: string): Promise<string> => {
    const f = p.rels.get(id)?.file;
    if (!f) return "";
    if (!pics.has(f)) {
      const b = await zip.file(f)?.async("nodebuffer");
      const ext = path.extname(f).slice(1).toLowerCase();
      // Pictures of Windows (EMF, WMF) are not shown by a browser.
      pics.set(f, b && /^(png|jpe?g|gif|svg|webp|bmp)$/.test(ext) ? picture(b, ext) : "");
    }
    return pics.get(f)!;
  };

  let ids = 0;
  /** Fill of a shape: CSS for a box, and the paint for an SVG path. */
  const fillOf = async (e: El | null, pg: Page, from: Part, own = ""): Promise<{ css: string; paint: string; defs: string } | null> => {
    const f = kids(e).find((x) => /^(noFill|solidFill|gradFill|blipFill|pattFill|grpFill)$/.test(x.localName));
    if (!f || f.localName === "grpFill") return null;
    if (f.localName === "noFill") return { css: "none", paint: "none", defs: "" };
    if (f.localName === "solidFill") { const c = color(f, pg, own); return c && { css: css(c), paint: css(c), defs: "" }; }
    if (f.localName === "pattFill") { const c = color(kid(f, "fgClr"), pg, own); return c && { css: css({ ...c, a: c.a * 0.5 }), paint: css({ ...c, a: c.a * 0.5 }), defs: "" }; }
    if (f.localName === "gradFill") {
      const stops = kids(kid(f, "gsLst")).map((g) => ({ p: num(g, "pos") / 1000, c: color(g, pg, own) })).filter((g): g is { p: number; c: Color } => Boolean(g.c)).sort((a, b) => a.p - b.p);
      if (!stops.length) return null;
      const id = `g${++ids}`, deg = num(kid(f, "lin"), "ang") / 60000, round = kid(f, "path");
      const list = stops.map((s) => `${css(s.c)} ${s.p}%`).join(",");
      const t = (deg * Math.PI) / 180, [dx, dy] = [Math.cos(t) / 2, Math.sin(t) / 2];
      const inner = stops.map((s) => `<stop offset="${s.p}%" stop-color="#${s.c.hex}" stop-opacity="${s.c.a}"/>`).join("");
      return {
        css: round ? `radial-gradient(${list})` : `linear-gradient(${deg + 90}deg,${list})`, paint: `url(#${id})`,
        defs: round ? `<radialGradient id="${id}">${inner}</radialGradient>` : `<linearGradient id="${id}" x1="${r2(0.5 - dx)}" y1="${r2(0.5 - dy)}" x2="${r2(0.5 + dx)}" y2="${r2(0.5 + dy)}">${inner}</linearGradient>`,
      };
    }
    const u = await src(from, at(kid(f, "blip"), "r:embed"));
    if (!u) return null;
    const id = `p${++ids}`;
    return { css: `url('${u}') center/100% 100% no-repeat`, paint: `url(#${id})`, defs: `<pattern id="${id}" width="1" height="1" patternContentUnits="objectBoundingBox"><image href="${u}" width="1" height="1" preserveAspectRatio="none"/></pattern>` };
  };
  const lineOf = (ln: El | null, pg: Page, own?: Color | null): { stroke: string; w: number; dash: string; head: boolean; tail: boolean } | null => {
    if (ln && kid(ln, "noFill")) return null;
    const c = (ln && color(kid(ln, "solidFill"), pg)) ?? (ln && color(kid(ln, "gradFill", "gsLst", "gs"), pg)) ?? own;
    if (!c) return null;
    const w = num(ln, "w", 9525) / PX;
    if (ln && at(ln, "w") === "0") return null;
    const d = at(kid(ln, "prstDash"), "val"), k = Math.max(w, 1);
    const dash = !d || d === "solid" ? "" : (/^(sys)?Dot$/i.test(d) ? [1, 2] : /DashDot/i.test(d) ? [4, 2, 1, 2] : /^lg/.test(d) ? [8, 3] : [3, 2]).map((x) => r2(x * k)).join(" ");
    const arrow = (n: string) => { const t = at(kid(ln, n), "type"); return Boolean(t && t !== "none"); };
    return { stroke: css(c), w, dash, head: arrow("headEnd"), tail: arrow("tailEnd") };
  };

  // ---------------------------------------------------------------- shapes
  const poly = (pts: number[][], w: number, h: number) => `M${pts.map(([x, y]) => `${r2(x * w)} ${r2(y * h)}`).join("L")}Z`;
  const outline = (sp: El, w: number, h: number): Array<{ d: string; fill: boolean; stroke: boolean }> => {
    const cust = kid(sp, "custGeom");
    if (cust) return kids(kid(cust, "pathLst")).map((p) => {
      const pw = num(p, "w") || w * PX, ph = num(p, "h") || h * PX;
      const X = (v: string) => r2((Number(v) || 0) * (w / pw)), Y = (v: string) => r2((Number(v) || 0) * (h / ph));
      let cx = 0, cy = 0, d = "";
      for (const c of kids(p)) {
        const pt = all(c, "pt").map((q) => [X(at(q, "x")), Y(at(q, "y"))]);
        if (pt.length) [cx, cy] = pt[pt.length - 1];
        if (c.localName === "moveTo") d += `M${pt[0]}`;
        else if (c.localName === "lnTo") d += `L${pt[0]}`;
        else if (c.localName === "cubicBezTo") d += `C${pt.join(" ")}`;
        else if (c.localName === "quadBezTo") d += `Q${pt.join(" ")}`;
        else if (c.localName === "close") d += "Z";
        else if (c.localName === "arcTo") {
          const rx = X(at(c, "wR")), ry = Y(at(c, "hR")), a = (num(c, "stAng") / 60000) * (Math.PI / 180), s = (num(c, "swAng") / 60000) * (Math.PI / 180);
          const [x0, y0] = [cx - rx * Math.cos(a), cy - ry * Math.sin(a)], n = Math.max(1, Math.ceil(Math.abs(s) / 2));
          for (let i = 1; i <= n; i++) (cx = r2(x0 + rx * Math.cos(a + (s * i) / n))), (cy = r2(y0 + ry * Math.sin(a + (s * i) / n))), (d += `A${rx} ${ry} 0 0 ${s > 0 ? 1 : 0} ${cx} ${cy}`);
        }
      }
      return { d, fill: at(p, "fill") !== "none", stroke: at(p, "stroke") !== "0" };
    });
    const geom = kid(sp, "prstGeom"), k = at(geom, "prst") || "rect", m = Math.min(w, h);
    const adj = (n: number, d: number) => { const g = kids(kid(geom, "avLst")).filter((x) => x.localName === "gd"), v = /val\s+(-?\d+)/.exec(at(g.find((x) => at(x, "name") === `adj${n}`) ?? (n === 1 ? g.find((x) => at(x, "name") === "adj") : null), "fmla"))?.[1]; return (v === undefined ? d : Number(v)) / 100000; };
    const round = (a: number, b: number, c: number, e: number) => `M${r2(a)} 0H${r2(w - b)}${b ? `A${r2(b)} ${r2(b)} 0 0 1 ${r2(w)} ${r2(b)}` : ""}V${r2(h - c)}${c ? `A${r2(c)} ${r2(c)} 0 0 1 ${r2(w - c)} ${r2(h)}` : ""}H${r2(e)}${e ? `A${r2(e)} ${r2(e)} 0 0 1 0 ${r2(h - e)}` : ""}V${r2(a)}${a ? `A${r2(a)} ${r2(a)} 0 0 1 ${r2(a)} 0` : ""}Z`;
    const oval = (rx: number, ry: number, back = false) => `M${r2(w / 2 - rx)} ${r2(h / 2)}a${r2(rx)} ${r2(ry)} 0 1 ${back ? 0 : 1} ${r2(rx * 2)} 0a${r2(rx)} ${r2(ry)} 0 1 ${back ? 0 : 1} ${r2(-rx * 2)} 0Z`;
    const pie = (from: number, to: number, hole = 0) => {
      let s = to - from; if (s <= 0) s += 360;
      const q = (a: number, f = 1) => `${r2(w / 2 + (w / 2) * f * Math.cos((a * Math.PI) / 180))} ${r2(h / 2 + (h / 2) * f * Math.sin((a * Math.PI) / 180))}`;
      const big = s > 180 ? 1 : 0;
      return hole ? `M${q(from)}A${r2(w / 2)} ${r2(h / 2)} 0 ${big} 1 ${q(to)}L${q(to, hole)}A${r2((w / 2) * hole)} ${r2((h / 2) * hole)} 0 ${big} 0 ${q(from, hole)}Z` : `M${r2(w / 2)} ${r2(h / 2)}L${q(from)}A${r2(w / 2)} ${r2(h / 2)} 0 ${big} 1 ${q(to)}Z`;
    };
    const a1 = (d: number) => adj(1, d);
    const star = (n: number, inner: number) => poly(Array.from({ length: n * 2 }, (_, i) => { const t = (Math.PI * i) / n - Math.PI / 2, r = (i % 2 ? inner : 1) / 2; return [0.5 + r * Math.cos(t), 0.5 + r * Math.sin(t)]; }), w, h);
    const s = (d: string, fill = true) => [{ d, fill, stroke: true }];
    const [tx, ty] = [m / w, m / h];
    switch (k) {
      case "line": case "straightConnector1": return s(`M0 0L${r2(w)} ${r2(h)}`, false);
      case "bentConnector2": return s(`M0 0H${r2(w)}V${r2(h)}`, false);
      case "bentConnector3": case "bentConnector4": case "bentConnector5": return s(`M0 0H${r2(w * a1(50000))}V${r2(h)}H${r2(w)}`, false);
      case "curvedConnector2": case "curvedConnector3": case "curvedConnector4": case "curvedConnector5": return s(`M0 0C${r2(w / 2)} 0 ${r2(w / 2)} ${r2(h)} ${r2(w)} ${r2(h)}`, false);
      case "ellipse": case "flowChartConnector": return s(oval(w / 2, h / 2));
      case "donut": { const t = a1(25000) * m; return s(oval(w / 2, h / 2) + oval(w / 2 - t, h / 2 - t, true)); }
      case "roundRect": case "flowChartAlternateProcess": case "wedgeRoundRectCallout": { const r = Math.min(0.5, k === "roundRect" ? a1(16667) : 0.16667) * m; return s(round(r, r, r, r)); }
      case "flowChartTerminator": return s(round(m / 2, m / 2, m / 2, m / 2));
      case "round1Rect": return s(round(0, a1(16667) * m, 0, 0));
      case "round2SameRect": { const r = a1(16667) * m, q = adj(2, 0) * m; return s(round(r, r, q, q)); }
      case "round2DiagRect": { const r = a1(16667) * m, q = adj(2, 0) * m; return s(round(r, q, r, q)); }
      case "snip1Rect": { const c = a1(16667); return s(poly([[0, 0], [1 - c * tx, 0], [1, c * ty], [1, 1], [0, 1]], w, h)); }
      case "snip2SameRect": { const c = a1(16667); return s(poly([[c * tx, 0], [1 - c * tx, 0], [1, c * ty], [1, 1], [0, 1], [0, c * ty]], w, h)); }
      case "triangle": case "flowChartExtract": { const x = k === "triangle" ? a1(50000) : 0.5; return s(poly([[x, 0], [1, 1], [0, 1]], w, h)); }
      case "rtTriangle": return s(poly([[0, 0], [1, 1], [0, 1]], w, h));
      case "diamond": case "flowChartDecision": return s(poly([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], w, h));
      case "parallelogram": case "flowChartInputOutput": { const c = a1(25000) * tx; return s(poly([[c, 0], [1, 0], [1 - c, 1], [0, 1]], w, h)); }
      case "trapezoid": { const c = a1(25000) * tx; return s(poly([[c, 0], [1 - c, 0], [1, 1], [0, 1]], w, h)); }
      case "hexagon": case "flowChartPreparation": { const c = a1(25000) * tx; return s(poly([[c, 0], [1 - c, 0], [1, 0.5], [1 - c, 1], [c, 1], [0, 0.5]], w, h)); }
      case "octagon": { const c = a1(29289); return s(poly([[c * tx, 0], [1 - c * tx, 0], [1, c * ty], [1, 1 - c * ty], [1 - c * tx, 1], [c * tx, 1], [0, 1 - c * ty], [0, c * ty]], w, h)); }
      case "pentagon": return s(poly([[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]], w, h));
      case "homePlate": { const c = a1(50000) * tx; return s(poly([[0, 0], [1 - c, 0], [1, 0.5], [1 - c, 1], [0, 1]], w, h)); }
      case "chevron": { const c = a1(50000) * tx; return s(poly([[0, 0], [1 - c, 0], [1, 0.5], [1 - c, 1], [0, 1], [c, 0.5]], w, h)); }
      case "rightArrow": case "leftArrow": case "leftRightArrow": {
        const t = (1 - a1(50000)) / 2, c = adj(2, 50000) * tx;
        if (k === "leftRightArrow") return s(poly([[0, 0.5], [c, 0], [c, t], [1 - c, t], [1 - c, 0], [1, 0.5], [1 - c, 1], [1 - c, 1 - t], [c, 1 - t], [c, 1]], w, h));
        const p = [[0, t], [1 - c, t], [1 - c, 0], [1, 0.5], [1 - c, 1], [1 - c, 1 - t], [0, 1 - t]];
        return s(poly(k === "leftArrow" ? p.map(([x, y]) => [1 - x, y]) : p, w, h));
      }
      case "downArrow": case "upArrow": {
        const t = (1 - a1(50000)) / 2, c = adj(2, 50000) * ty, p = [[t, 0], [1 - t, 0], [1 - t, 1 - c], [1, 1 - c], [0.5, 1], [0, 1 - c], [t, 1 - c]];
        return s(poly(k === "upArrow" ? p.map(([x, y]) => [x, 1 - y]) : p, w, h));
      }
      case "plus": case "mathPlus": { const c = a1(25000), [x, y] = [c * tx, c * ty]; return s(poly([[x, 0], [1 - x, 0], [1 - x, y], [1, y], [1, 1 - y], [1 - x, 1 - y], [1 - x, 1], [x, 1], [x, 1 - y], [0, 1 - y], [0, y], [x, y]], w, h)); }
      case "star4": return s(star(4, 0.38)); case "star5": return s(star(5, 0.4)); case "star6": return s(star(6, 0.58)); case "star8": return s(star(8, 0.75));
      case "pie": return s(pie(num1(geom, 1, 0), num1(geom, 2, 16200000)));
      case "blockArc": return s(pie(num1(geom, 1, 10800000), num1(geom, 2, 0), Math.max(0.01, 1 - 2 * (m / Math.max(w, h)) * adj(3, 25000))));
      case "arc": return [{ d: pie(num1(geom, 1, 16200000), num1(geom, 2, 0)).replace(/^M[^L]+L/, "M").replace(/Z$/, ""), fill: false, stroke: true }];
      case "cloud": case "cloudCallout": return s(`M${r2(w * 0.2)} ${r2(h * 0.85)}${[[-0.12, -0.27, 0.16], [0.09, -0.27, 0.17], [0.22, -0.2, 0.17], [0.27, -0.02, 0.17], [0.2, 0.22, 0.17], [0.07, 0.28, 0.17], [-0.16, 0.26, 0.17], [-0.28, 0.06, 0.18]].map(([x, y, r]) => `a${r2(w * r)} ${r2(h * r)} 0 0 1 ${r2(w * x)} ${r2(h * y)}`).join("")}Z`);
      case "can": case "flowChartMagneticDisk": { const e = Math.min(h / 4, m * 0.125 * 2); return s(`M0 ${r2(e / 2)}A${r2(w / 2)} ${r2(e / 2)} 0 0 1 ${r2(w)} ${r2(e / 2)}V${r2(h - e / 2)}A${r2(w / 2)} ${r2(e / 2)} 0 0 1 0 ${r2(h - e / 2)}Z`); }
      case "frame": { const c = a1(12500) * m; return s(`M0 0H${w}V${h}H0ZM${c} ${c}V${h - c}H${w - c}V${c}Z`); }
      default: return s(`M0 0H${r2(w)}V${r2(h)}H0Z`);
    }
  };
  function num1(geom: El, n: number, d: number): number {
    const v = /val\s+(-?\d+)/.exec(at(kids(kid(geom, "avLst")).find((x) => at(x, "name") === `adj${n}`), "fmla"))?.[1];
    return (v === undefined ? d : Number(v)) / 60000;
  }

  // ---------------------------------------------------------------- texts
  const font = (f: string, pg: Page): string => {
    const n = f.startsWith("+mj") ? pg.fonts.major : f.startsWith("+mn") ? pg.fonts.minor : f;
    return n.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 60);
  };
  interface Style { ppr: El[]; rpr: El[] }
  /** The properties of a level, the nearest first: the shape, its place in the layout, in the master, the styles of the master. */
  const levels = (lists: Array<El | null>, lvl: number): Style => {
    const ppr = lists.map((l) => kid(l, `lvl${lvl + 1}pPr`)).filter(Boolean);
    return { ppr, rpr: ppr.map((p) => kid(p, "defRPr")).filter(Boolean) };
  };
  const first = (list: El[], n: string) => { for (const e of list) if (e?.hasAttribute?.(n)) return at(e, n); return ""; };
  const firstKid = (list: El[], ...n: string[]) => { for (const e of list) { const k = kids(e).find((x) => n.includes(x.localName)); if (k) return k; } return null; };
  const bodyText = (tx: El | null, pg: Page, lists: Array<El | null>, bodies: El[], base: { color?: Color | null; ink?: Color | null; size?: number; align?: string; bold?: boolean }): string => {
    const fit = firstKid(bodies.slice(0, 1), "normAutofit"), k = fit ? num(fit, "fontScale", 100000) / 100000 : 1, tight = fit ? num(fit, "lnSpcReduction") / 100000 : 0;
    const count: number[] = [];
    return kids(tx).filter((p) => p.localName === "p").map((p) => {
      const own = kid(p, "pPr"), lvl = num(own, "lvl"), st = levels(lists, lvl), ppr = [own, ...st.ppr].filter(Boolean);
      const sizeOf = (r: El | null) => (Number(first([r, ...st.rpr].filter(Boolean), "sz")) / 100 || base.size || 18) * k * (4 / 3);
      const runs = kids(p).filter((r) => /^(r|br|fld)$/.test(r.localName));
      const main = sizeOf(kid(runs[0], "rPr") ?? kid(p, "endParaRPr"));
      const html = runs.map((r) => {
        if (r.localName === "br") return "<br>";
        const rp = kid(r, "rPr"), chain = [rp, ...st.rpr].filter(Boolean);
        // The colour of the style of the shape comes before the ones of the presentation.
        const near = base.ink ? [rp, kid(kid(lists[0], `lvl${lvl + 1}pPr`), "defRPr")].filter(Boolean) : chain;
        const c = color(firstKid(near, "solidFill") ?? kid(firstKid(near, "gradFill"), "gsLst", "gs"), pg) ?? base.ink ?? base.color;
        const t = kids(r).filter((x) => x.localName === "t").map((x) => x.textContent ?? "").join("");
        const face = first([firstKid(chain, /[\u0590-\u06ff]/.test(t) ? "cs" : "latin"), firstKid(chain, "latin")].filter(Boolean), "typeface");
        const s = [`font-size:${r2(sizeOf(rp))}px`];
        if (c) s.push(`color:${css(c)}`);
        if (face) s.push(`font-family:'${font(face, pg)}',var(--f)`);
        const b = first(chain, "b"); if (b === "1" || b === "true" || (!b && base.bold)) s.push("font-weight:700");
        // "Segoe UI Light", "Semibold": the weight is in the name.
        else if (/\blight\b/i.test(face)) s.push("font-weight:300"); else if (/semi ?bold/i.test(face)) s.push("font-weight:600");
        if (/^(1|true)$/.test(first(chain, "i"))) s.push("font-style:italic");
        const u = first(chain, "u"), x = first(chain, "strike"); if ((u && u !== "none") || (x && x !== "noStrike")) s.push(`text-decoration:${[u && u !== "none" ? "underline" : "", x && x !== "noStrike" ? "line-through" : ""].join(" ")}`);
        const sp = Number(first(chain, "spc")); if (sp && !/[\u0600-\u06ff]/.test(t)) s.push(`letter-spacing:${r2((sp / 100) * (4 / 3))}px`);
        const up = Number(first(chain, "baseline")); if (up) s.push(`vertical-align:${up > 0 ? "super" : "sub"}`, "font-size:.66em");
        if (first(chain, "cap") === "all") s.push("text-transform:uppercase");
        return `<span style="${s.join(";")}">${esc(t).replace(/ {2}/g, " &nbsp;")}</span>`;
      }).join("");
      const rtl = first(ppr, "rtl") === "1";
      const algn = first(ppr, "algn") || base.align || (rtl ? "r" : "l");
      // In a right-to-left paragraph the file says "r" for the right and "l" for the left, as they are seen.
      const s = [`text-align:${{ ctr: "center", r: "right", just: "justify", dist: "justify" }[algn] ?? "left"}`, `direction:${rtl ? "rtl" : "ltr"}`];
      const space = (n: string) => { const e = firstKid(ppr, n), pt = kid(e, "spcPts"), pc = kid(e, "spcPct"); return pt ? (num(pt, "val") / 100) * (4 / 3) : pc ? (num(pc, "val") / 100000) * main : 0; };
      const [sb, sa] = [space("spcBef"), space("spcAft")];
      if (sb) s.push(`padding-top:${r2(sb)}px`); if (sa) s.push(`padding-bottom:${r2(sa)}px`);
      const ls = firstKid(ppr, "lnSpc"), pts = kid(ls, "spcPts");
      s.push(`line-height:${pts ? `${r2((num(pts, "val") / 100) * (4 / 3))}px` : r2((num(kid(ls, "spcPct"), "val", 100000) / 100000 - tight) * 1.2)}`, `font-size:${r2(main)}px`);
      const mar = Number(first(ppr, "marL")) / PX || 0, mr = Number(first(ppr, "marR")) / PX || 0, ind = Number(first(ppr, "indent")) / PX || 0;
      const bu = firstKid(ppr, "buNone", "buChar", "buAutoNum", "buBlip");
      let mark = "";
      if (bu && bu.localName !== "buNone" && runs.length) {
        count.length = lvl + 1;
        if (bu.localName === "buAutoNum") {
          count[lvl] = (count[lvl] ?? num(bu, "startAt", 1) - 1) + 1;
          const t = at(bu, "type"), n = count[lvl], v = /^alpha/.test(t) ? String.fromCharCode((/Uc/.test(t) ? 64 : 96) + (((n - 1) % 26) + 1)) : String(n);
          mark = /ParenBoth/.test(t) ? `(${v})` : /ParenR/.test(t) ? `${v})` : /Plain/.test(t) ? v : `${v}.`;
        } else {
          // Signs of the Wingdings fonts, as ordinary characters.
          const ch = at(bu, "char"), face = at(firstKid(ppr, "buFont"), "typeface");
          mark = /wingdings|symbol/i.test(face) ? ({ "§": "▪", "ü": "✓", "Ø": "➢", "v": "❖", "q": "❑", "·": "•", "à": "→", "n": "■", "l": "●" }[ch] ?? "•") : ch || "•";
        }
        const bc = color(firstKid(ppr, "buClr"), pg), w = Math.max(-ind, main * 0.9);
        mark = `<span style="display:inline-block;width:${r2(w)}px;text-indent:0${bc ? `;color:${css(bc)}` : ""}">${esc(mark)}</span>`;
        if (!html.includes("<span")) mark = "";
      } else if (!runs.length) count.length = 0;
      else count.length = Math.min(count.length, lvl);
      s.push(rtl ? `padding-right:${r2(Math.max(0, mar))}px;padding-left:${r2(mr)}px` : `padding-left:${r2(Math.max(0, mar))}px;padding-right:${r2(mr)}px`, `text-indent:${r2(mark ? Math.min(0, ind) : ind)}px`);
      const c = !html ? "&nbsp;" : mark.replace(/^<span style="/, `<span style="${/color:/.test(mark) ? "" : /color:[^;"]+/.exec(html)?.[0] ? `${/(?:^|[;"])(color:[^;"]+)/.exec(html)![1]};` : ""}`) + html;
      return `<p style="${s.join(";")}">${c}</p>`;
    }).join("");
  };

  // ---------------------------------------------------------------- tables
  const table = async (t: El, pg: Page, from: Part, w: number): Promise<string> => {
    const cols = kids(kid(t, "tblGrid")).map((c) => num(c, "w") / PX), pr = kid(t, "tblPr"), styled = Boolean(kid(pr, "tableStyleId"));
    const rtl = at(pr, "rtl") === "1", accent = pg.colors.accent1 ?? "4472C4", head = at(pr, "firstRow") === "1" && styled, bands = at(pr, "bandRow") === "1" && styled;
    const rows: string[] = [];
    for (const [ri, r] of kids(t).filter((x) => x.localName === "tr").entries()) {
      const cells: string[] = [];
      for (const c of kids(r).filter((x) => x.localName === "tc")) {
        if (at(c, "hMerge") === "1" || at(c, "vMerge") === "1") continue;
        const p = kid(c, "tcPr"), top = head && ri === 0;
        const f = (await fillOf(p, pg, from)) ?? (top ? { css: `#${accent}` } : bands ? { css: css({ hex: hexOf(rgb(accent).map((q) => 255 - (255 - q) * (ri % 2 ? 0.2 : 0.08))), a: 1 }) } : null);
        const s = [`padding:${r2(num(p, "marT", 45720) / PX)}px ${r2(num(p, "marR", 91440) / PX)}px ${r2(num(p, "marB", 45720) / PX)}px ${r2(num(p, "marL", 91440) / PX)}px`, `vertical-align:${{ ctr: "middle", b: "bottom" }[at(p, "anchor")] ?? "top"}`];
        // Cells of the same colour touch each other, without a hair of light between them.
        if (f) s.push(`background:${f.css}`, ...(/^#/.test(f.css) && !styled ? [`box-shadow:.6px 0 0 ${f.css},-.6px 0 0 ${f.css}`] : []));
        for (const [n, side] of [["lnL", "left"], ["lnR", "right"], ["lnT", "top"], ["lnB", "bottom"]]) {
          const e = kid(p, n), l = e ? lineOf(e, pg) : styled ? { stroke: "#fff", w: 1, dash: "" } : null;
          if (l) s.push(`border-${side}:${r2(Math.max(0.5, l.w))}px ${l.dash ? "dashed" : "solid"} ${l.stroke}`);
        }
        const [gs, rs] = [num(c, "gridSpan", 1), num(c, "rowSpan", 1)];
        cells.push(`<td${gs > 1 ? ` colspan="${gs}"` : ""}${rs > 1 ? ` rowspan="${rs}"` : ""} style="${s.join(";")}">${bodyText(kid(c, "txBody"), pg, [], [], { color: top ? { hex: "ffffff", a: 1 } : { hex: pg.colors[pg.map.tx1 ?? "dk1"] ?? "000000", a: 1 }, bold: top })}</td>`);
      }
      rows.push(`<tr style="height:${r2(num(r, "h") / PX)}px">${cells.join("")}</tr>`);
    }
    return `<table${rtl ? ' dir="rtl"' : ""} style="width:${r2(cols.reduce((a, b) => a + b, 0) || w)}px"><colgroup>${cols.map((c) => `<col style="width:${r2(c)}px">`).join("")}</colgroup>${rows.join("")}</table>`;
  };

  // ---------------------------------------------------------------- charts
  const cache = (e: El | null): string[] => {
    const c = all(e, "numCache")[0] ?? all(e, "strCache")[0] ?? all(e, "numLit")[0] ?? all(e, "strLit")[0];
    const lvl = c ?? all(e, "lvl")[0], out: string[] = [];
    for (const p of kids(lvl).filter((x) => x.localName === "pt")) out[num(p, "idx")] = kid(p, "v")?.textContent ?? "";
    return Array.from(out, (x) => x ?? "");
  };
  const say = (v: number, f: string) => {
    if (/%/.test(f)) return `${r2(v * 100).toLocaleString("en-US", { maximumFractionDigits: /\.0/.test(f) ? 1 : 0 })}%`;
    return v.toLocaleString("en-US", { maximumFractionDigits: 2, useGrouping: Math.abs(v) >= 1000 && !/^0*$/.test(f) });
  };
  const chart = async (name: string, pg: Page, w: number, h: number): Promise<string> => {
    const p = await part(name), area = kid(p?.xml, "chart", "plotArea");
    if (!area) return "";
    const kinds = kids(area).filter((x) => /Chart$/.test(x.localName)), out: string[] = [];
    const theme = [1, 2, 3, 4, 5, 6].map((i) => pg.colors[`accent${i}`] ?? "5C8276");
    const ink = (e: El | null, d = "444444"): { c: string; z: number; b: boolean } => { const r = all(e, "defRPr")[0] ?? all(e, "rPr")[0]; const c = color(kid(r, "solidFill"), pg); return { c: c ? css(c) : `#${d}`, z: (num(r, "sz", 1200) / 100) * (4 / 3), b: at(r, "b") === "1" }; };
    interface S { name: string; v: number[]; color: string; pts: Map<number, string>; labels: El | null; kind: string; fmt: string }
    const series: S[] = [];
    let cats: string[] = [];
    for (const k of kinds) for (const s of kids(k).filter((x) => x.localName === "ser")) {
      const sp = kid(s, "spPr"), i = series.length, val = kid(s, "val") ?? kid(s, "yVal");
      const c = color(kid(sp, "solidFill"), pg) ?? color(kid(sp, "ln", "solidFill"), pg) ?? color(kid(sp, "gradFill", "gsLst", "gs"), pg);
      const cat = cache(kid(s, "cat") ?? kid(s, "xVal"));
      if (cat.length > cats.length) cats = cat;
      series.push({
        name: cache(kid(s, "tx")).join(" ").trim(), v: cache(val).map((x) => (x === "" ? NaN : Number(x))), color: c ? css(c) : `#${theme[i % 6]}`,
        pts: new Map(kids(s).filter((x) => x.localName === "dPt").map((d) => { const q = color(kid(d, "spPr", "solidFill"), pg); return [num(kid(d, "idx"), "val"), q ? css(q) : ""] as [number, string]; }).filter(([, q]) => q)),
        labels: kid(s, "dLbls") ?? kid(k, "dLbls"), kind: k.localName, fmt: all(val, "formatCode")[0]?.textContent ?? "",
      });
    }
    if (!series.length) return "";
    const n = Math.max(cats.length, ...series.map((s) => s.v.length));
    cats = Array.from({ length: n }, (_, i) => cats[i] || String(i + 1));
    const tx = (x: number, y: number, t: string, o: { c: string; z: number; b?: boolean }, a = "middle", turn = 0) => out.push(`<text x="${r2(x)}" y="${r2(y)}" fill="${o.c}" font-size="${r2(o.z)}" text-anchor="${a}"${o.b ? ' font-weight="700"' : ""}${turn ? ` transform="rotate(${turn} ${r2(x)} ${r2(y)})"` : ""}>${esc(t)}</text>`);
    const wide = (t: string, z: number) => [...t].reduce((q, c) => q + (/[\u0600-\u06ff]/.test(c) ? 0.48 : 0.56), 0) * z;
    const cut = (t: string, z: number, room: number) => { if (wide(t, z) <= room) return t; let q = t; while (q.length > 1 && wide(`${q}…`, z) > room) q = q.slice(0, -1); return `${q.trim()}…`; };
    const shows = (d: El | null, k: string) => d && at(kid(d, k), "val") === "1" && at(kid(d, "delete"), "val") !== "1";
    let [x0, y0, x1, y1] = [8, 8, w - 8, h - 8];
    const title = kid(p!.xml, "chart", "title"), tt = title ? all(title, "t").map((t) => t.textContent).join("") : "";
    if (tt) { const o = ink(title, "333333"); tx(w / 2, y0 + o.z, cut(tt, o.z, w - 20), o); y0 += o.z * 1.7; }
    const round = /^(pie|doughnut|ofPie|pie3D)Chart$/.test(kinds[0].localName);
    const legend = kid(p!.xml, "chart", "legend");
    if (legend) {
      const o = ink(legend), items = round ? cats.map((c, i) => ({ t: c, c: series[0].pts.get(i) ?? `#${theme[i % 6]}` })) : series.filter((s) => s.name).map((s) => ({ t: s.name, c: s.color }));
      const pos = at(kid(legend, "legendPos"), "val") || "r", box = o.z * 0.7;
      if (items.length && /^[rl]/.test(pos)) {
        const lw = Math.min(w * 0.35, Math.max(...items.map((i) => wide(i.t, o.z))) + box + 14), lx = pos[0] === "l" ? x0 : x1 - lw;
        items.forEach((i, k) => { const y = (y0 + y1) / 2 + (k - (items.length - 1) / 2) * o.z * 1.6; out.push(`<rect x="${r2(lx)}" y="${r2(y - box / 2)}" width="${r2(box)}" height="${r2(box)}" rx="2" fill="${i.c}"/>`); tx(lx + box + 6, y + o.z * 0.35, cut(i.t, o.z, lw - box - 8), o, "start"); });
        if (pos[0] === "l") x0 += lw + 8; else x1 -= lw + 8;
      } else if (items.length) {
        const lines: Array<typeof items> = [[]]; let at0 = 0;
        for (const i of items) { const q = wide(i.t, o.z) + box + 24; if (at0 && at0 + q > x1 - x0) (lines.push([]), (at0 = 0)); lines[lines.length - 1].push(i); at0 += q; }
        const lh = o.z * 1.6, top = pos === "t" ? y0 : y1 - lines.length * lh;
        lines.forEach((l, k) => { let x = (x0 + x1) / 2 - l.reduce((a, i) => a + wide(i.t, o.z) + box + 24, -18) / 2; const y = top + (k + 0.5) * lh; for (const i of l) { out.push(`<rect x="${r2(x)}" y="${r2(y - box / 2)}" width="${r2(box)}" height="${r2(box)}" rx="2" fill="${i.c}"/>`); tx(x + box + 6, y + o.z * 0.35, i.t, o, "start"); x += wide(i.t, o.z) + box + 24; } });
        if (pos === "t") y0 += lines.length * lh + 6; else y1 -= lines.length * lh + 6;
      }
    }
    if (round) {
      const s = series[0], sum = s.v.reduce((a, b) => a + (b > 0 ? b : 0), 0) || 1, r = Math.min(x1 - x0, y1 - y0) / 2 - 4, [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
      const hole = kinds[0].localName === "doughnutChart" ? num(kid(kinds[0], "holeSize"), "val", 50) / 100 : 0;
      const o = ink(s.labels, hole ? "ffffff" : "333333"), edge = lineOf(kid(kids(kinds[0]).find((q) => q.localName === "ser"), "spPr", "ln"), pg);
      let a = -Math.PI / 2 + (num(kid(kinds[0], "firstSliceAng"), "val") * Math.PI) / 180;
      s.v.forEach((v, i) => {
        if (!(v > 0)) return;
        const b = a + Math.min(Math.PI * 1.99999, (v / sum) * Math.PI * 2), q = (t: number, f: number) => `${r2(cx + r * f * Math.cos(t))} ${r2(cy + r * f * Math.sin(t))}`, big = b - a > Math.PI ? 1 : 0;
        out.push(`<path d="M${q(a, 1)}A${r2(r)} ${r2(r)} 0 ${big} 1 ${q(b, 1)}L${hole ? `${q(b, hole)}A${r2(r * hole)} ${r2(r * hole)} 0 ${big} 0 ${q(a, hole)}` : `${r2(cx)} ${r2(cy)}`}Z" fill="${s.pts.get(i) ?? `#${theme[i % 6]}`}" stroke="${edge?.stroke ?? "#fff"}" stroke-width="${edge?.w ?? 1}"/>`);
        const dl = kids(s.labels).find((q) => q.localName === "dLbl" && num(kid(q, "idx"), "val", -1) === i) ?? s.labels;
        const words = [shows(dl, "showCatName") && cats[i], shows(dl, "showVal") && say(v, at(kid(dl, "numFmt"), "formatCode") || s.fmt), shows(dl, "showPercent") && `${Math.round((v / sum) * 100)}%`].filter(Boolean).join(" ");
        const m = (a + b) / 2, d = r * (hole ? (1 + hole) / 2 : 0.66);
        if (words && b - a > 0.2) tx(cx + d * Math.cos(m), cy + d * Math.sin(m) + o.z * 0.35, words, o);
        a = b;
      });
    } else {
      const bars = kinds.find((k) => /^bar/.test(k.localName)), across = at(kid(bars, "barDir"), "val") === "bar";
      const mode = at(kid(kinds[0], "grouping"), "val"), stacked = /stacked/i.test(mode), pct = mode === "percentStacked";
      const axis = (re: RegExp) => kids(area).find((x) => re.test(x.localName)) ?? null;
      const ca = axis(/^(cat|date)Ax$/), va = axis(/^valAx$/), flip = at(kid(ca, "scaling", "orientation"), "val") === "maxMin";
      const gone = (a: El | null) => !a || at(kid(a, "delete"), "val") === "1" || at(kid(a, "tickLblPos"), "val") === "none";
      const total = (i: number) => series.reduce((a, s) => a + Math.abs(s.v[i] || 0), 0) || 1;
      const V = (s: S, i: number) => (pct ? ((s.v[i] || 0) / total(i)) * 100 : s.v[i]);
      const sums = cats.map((_, i) => series.filter((s) => /^bar|^area/.test(s.kind)).reduce((a, s) => a + (V(s, i) || 0), 0));
      const vals = [...(stacked ? sums : []), ...series.flatMap((s) => (stacked && /^bar|^area/.test(s.kind) ? [] : s.v.filter(Number.isFinite)))];
      let lo = Math.min(0, ...vals), hi = Math.max(...vals, lo + 1e-9);
      const labeled = series.some((s) => shows(s.labels, "showVal"));
      const step = (() => { const q = (hi - lo) / 5, e = 10 ** Math.floor(Math.log10(q)); return [1, 2, 2.5, 5, 10].map((x) => x * e).find((x) => x >= q)!; })();
      const min = kid(va, "scaling", "min"), max = kid(va, "scaling", "max");
      if (min) lo = num(min, "val"); else lo = Math.floor(lo / step) * step;
      if (max) hi = num(max, "val"); else hi = gone(va) ? hi * (labeled ? 1.12 : 1.04) : Math.ceil((hi * 1.02) / step) * step;
      const co = ink(ca), vo = ink(va), vf = at(kid(va, "numFmt"), "formatCode");
      const ticks: number[] = []; for (let v = lo; v <= hi + step / 1e3; v += step) ticks.push(v);
      const grid = kid(va, "majorGridlines"), gl = grid ? lineOf(kid(grid, "spPr", "ln"), pg, { hex: "d9d9d9", a: 1 }) : null;
      const vRoom = gone(va) ? 0 : across ? vo.z * 1.6 : Math.max(...ticks.map((t) => wide(say(t, vf), vo.z))) + 8;
      const cRoom = gone(ca) ? 0 : across ? Math.min(w * 0.42, Math.max(...cats.map((c) => wide(c, co.z))) + 10) : 0;
      let turned = false;
      const valueRight = flip && !across, catRight = across && at(kid(va, "scaling", "orientation"), "val") === "maxMin";
      if (across) { if (catRight) x1 -= cRoom; else x0 += cRoom; y1 -= vRoom; if (labeled) (catRight ? (x0 += 0) : (x1 -= 0)); }
      else { if (valueRight) x1 -= vRoom; else x0 += vRoom; if (!gone(ca)) { const each = (x1 - x0) / n; turned = Math.max(...cats.map((c) => wide(c, co.z))) > each * 1.9; y1 -= turned ? Math.min(h * 0.3, Math.max(...cats.map((c) => wide(c, co.z))) * 0.75 + 8) : co.z * (cats.some((c) => wide(c, co.z) > each - 4) ? 2.7 : 1.5); } }
      const P = (v: number) => { const k = (v - lo) / (hi - lo); return across ? (catRight ? x1 - k * (x1 - x0) : x0 + k * (x1 - x0)) : y1 - k * (y1 - y0); };
      const band = (across ? y1 - y0 : x1 - x0) / n, C = (i: number) => (across ? (flip ? y0 + (i + 0.5) * band : y1 - (i + 0.5) * band) : flip ? x1 - (i + 0.5) * band : x0 + (i + 0.5) * band);
      for (const t of ticks) {
        const p = P(t);
        if (gl) out.push(across ? `<path d="M${r2(p)} ${r2(y0)}V${r2(y1)}" stroke="${gl.stroke}" stroke-width="${gl.w}"/>` : `<path d="M${r2(x0)} ${r2(p)}H${r2(x1)}" stroke="${gl.stroke}" stroke-width="${gl.w}"/>`);
        if (!gone(va)) { if (across) tx(p, y1 + vo.z * 1.3, say(t, vf), vo); else tx(valueRight ? x1 + 6 : x0 - 6, p + vo.z * 0.35, say(t, vf), vo, valueRight ? "start" : "end"); }
      }
      const barS = series.filter((s) => /^bar/.test(s.kind)), gap = num(kid(bars, "gapWidth"), "val", 150) / 100, m = stacked ? 1 : barS.length || 1, bw = band / (m + gap), base = P(Math.max(lo, Math.min(hi, 0)));
      const up = new Array(n).fill(0), down = new Array(n).fill(0);
      const label = (s: S, i: number, x: number, y: number, a = "middle") => { if (shows(s.labels, "showVal")) { const f = at(kid(s.labels, "numFmt"), "formatCode") || s.fmt; tx(x, y, say(s.v[i], f), ink(s.labels), a); } };
      barS.forEach((s, k) => s.v.forEach((v0, i) => {
        const v = V(s, i); if (!Number.isFinite(v) || i >= n) return;
        const from = stacked ? (v >= 0 ? up : down)[i] : 0, to = from + v;
        if (stacked) (v >= 0 ? up : down)[i] = to;
        const a = stacked ? P(from) : base, b = P(to), mid = C(i) + (stacked ? 0 : ((flip && !across) || (across && !flip) ? -1 : 1) * (k - (m - 1) / 2) * bw), c = s.pts.get(i) ?? s.color;
        out.push(across ? `<rect x="${r2(Math.min(a, b))}" y="${r2(mid - bw / 2)}" width="${r2(Math.abs(b - a))}" height="${r2(bw)}" fill="${c}"/>` : `<rect x="${r2(mid - bw / 2)}" y="${r2(Math.min(a, b))}" width="${r2(bw)}" height="${r2(Math.abs(b - a))}" fill="${c}"/>`);
        const o = ink(s.labels), inside = stacked || /^(ctr|inEnd|inBase)$/.test(at(kid(s.labels, "dLblPos"), "val"));
        if (across) label(s, i, inside ? (a + b) / 2 : b + (catRight ? -6 : 6), mid + o.z * 0.35, inside ? "middle" : catRight ? "end" : "start"); else label(s, i, mid, inside ? (a + b) / 2 + o.z * 0.35 : v0 < 0 ? b + o.z * 1.1 : b - 6);
      }));
      const under = new Array(n).fill(0);
      for (const s of series.filter((q) => !/^bar/.test(q.kind))) {
        const isArea = /^area/.test(s.kind), pt = s.v.map((_, i) => { const v = V(s, i), t = isArea && stacked ? (under[i] += v || 0) : v; return Number.isFinite(v) ? [C(i), P(t)] : null; }).filter((q): q is number[] => Boolean(q));
        if (!pt.length) continue;
        const d = `M${pt.map((q) => q.map(r2).join(" ")).join("L")}`;
        if (isArea) out.push(`<path d="${d}L${r2(pt[pt.length - 1][0])} ${r2(base)}L${r2(pt[0][0])} ${r2(base)}Z" fill="${s.color}" fill-opacity=".75"/>`);
        else {
          if (s.kind !== "scatterChart") out.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`);
          if (n <= 40) for (const q of pt) out.push(`<circle cx="${r2(q[0])}" cy="${r2(q[1])}" r="4.5" fill="${s.color}"/>`);
        }
        s.v.forEach((v, i) => Number.isFinite(v) && label(s, i, C(i), P(V(s, i)) - 11));
      }
      const al = ca && kid(ca, "spPr", "ln") ? lineOf(kid(ca, "spPr", "ln"), pg) : null;
      if (al) out.push(across ? `<path d="M${r2(base)} ${r2(y0)}V${r2(y1)}" stroke="${al.stroke}" stroke-width="${al.w}"/>` : `<path d="M${r2(x0)} ${r2(base)}H${r2(x1)}" stroke="${al.stroke}" stroke-width="${al.w}"/>`);
      if (!gone(ca)) cats.forEach((c, i) => {
        if (n > 30 && i % Math.ceil(n / 24)) return;
        if (across) return tx(catRight ? x1 + 7 : x0 - 7, C(i) + co.z * 0.35, cut(c, co.z, cRoom - 8), co, catRight ? "start" : "end");
        if (turned) return tx(C(i), y1 + co.z * 1.1, cut(c, co.z, h * 0.36), co, "end", -45);
        // Two lines when the name is wider than its place.
        const words = c.split(/\s+/), l = [""];
        for (const q of words) { if (l[l.length - 1] && wide(`${l[l.length - 1]} ${q}`, co.z) > band - 4 && l.length < 2) l.push(q); else l[l.length - 1] = `${l[l.length - 1]} ${q}`.trim(); }
        l.forEach((q, k) => tx(C(i), y1 + co.z * (1.2 + k * 1.15), cut(q, co.z, Math.max(band * 1.05, 24)), co));
      });
    }
    return `<svg width="${r2(w)}" height="${r2(h)}" viewBox="0 0 ${r2(w)} ${r2(h)}" style="font-family:var(--f)">${out.join("")}</svg>`;
  };

  // ---------------------------------------------------------------- one slide
  interface Frame { x: number; y: number; w: number; h: number; rot: number; fh: boolean; fv: boolean }
  type Move = (f: Frame) => Frame;
  const frameOf = (x: El | null): Frame | null => {
    const o = kid(x, "off"), e = kid(x, "ext");
    return o && e ? { x: num(o, "x") / PX, y: num(o, "y") / PX, w: num(e, "cx") / PX, h: num(e, "cy") / PX, rot: num(x, "rot") / 60000, fh: at(x, "flipH") === "1", fv: at(x, "flipV") === "1" } : null;
  };
  const phOf = (e: El) => kid(e, "nvSpPr", "nvPr", "ph") ?? kid(e, "nvPicPr", "nvPr", "ph") ?? kid(e, "nvGraphicFramePr", "nvPr", "ph");
  const placeIn = (p: Part | null, ph: El): El | null => {
    const [t, i] = [at(ph, "type") || "body", at(ph, "idx")];
    const same = (a: string) => (/^(ctrTitle|title)$/.test(a) ? "title" : /^(subTitle|body|obj|)$/.test(a) ? "body" : a);
    const list = kids(kid(p?.xml, "cSld", "spTree")).filter((e) => phOf(e));
    return list.find((e) => i && at(phOf(e), "idx") === i) ?? list.find((e) => same(at(phOf(e), "type") || "body") === same(t)) ?? null;
  };
  const box = (f: Frame, inner: string, more = "", noFlip = false) => {
    const t = [f.rot ? `rotate(${r2(f.rot)}deg)` : "", !noFlip && (f.fh || f.fv) ? `scale(${f.fh ? -1 : 1},${f.fv ? -1 : 1})` : ""].filter(Boolean).join(" ");
    return `<div style="left:${r2(f.x)}px;top:${r2(f.y)}px;width:${r2(f.w)}px;height:${r2(f.h)}px${t ? `;transform:${t}` : ""}${more}">${inner}</div>`;
  };
  const draw = async (tree: El | null, from: Part, pg: Page, move: Move, own: boolean, deep = 0): Promise<string> => {
    const out: string[] = [];
    if (deep > 12) return "";
    for (const e of kids(tree)) {
      try {
        let n = e;
        if (n.localName === "AlternateContent") n = kids(kid(n, "Fallback"))[0] ?? kids(kid(n, "Choice"))[0];
        if (!n) continue;
        const nv = kids(n).find((x) => /^nv.*Pr$/.test(x.localName));
        if (at(kid(nv, "cNvPr"), "hidden") === "1") continue;
        const ph = phOf(n);
        // The places of the master and of the layout are models, not drawings.
        if (ph && !own) continue;
        if (n.localName === "grpSp") {
          const x = kid(n, "grpSpPr", "xfrm"), g = frameOf(x);
          if (!g) { out.push(await draw(n, from, pg, move, own, deep + 1)); continue; }
          const o = kid(x, "chOff"), c = kid(x, "chExt"), [ox, oy] = [num(o, "x") / PX, num(o, "y") / PX], kx = g.w / (num(c, "cx") / PX || g.w || 1), ky = g.h / (num(c, "cy") / PX || g.h || 1);
          const f = move(g), inner = await draw(n, from, pg, (q) => ({ ...q, x: (q.x - ox) * kx * (f.w / (g.w || 1)), y: (q.y - oy) * ky * (f.h / (g.h || 1)), w: q.w * kx * (f.w / (g.w || 1)), h: q.h * ky * (f.h / (g.h || 1)) }), own, deep + 1);
          out.push(box(f, inner));
          continue;
        }
        const inL = ph && own ? placeIn(pg.layout, ph) : null, inM = ph && own ? placeIn(pg.master, ph) : null;
        const models = [inL, inM].filter(Boolean) as El[];
        const sp = kid(n, "spPr");
        const f0 = frameOf(kid(sp, "xfrm")) ?? frameOf(kid(n, "xfrm")) ?? models.map((m) => frameOf(kid(m, "spPr", "xfrm"))).find(Boolean) ?? null;
        if (!f0) continue;
        const f = move(f0);
        if (n.localName === "graphicFrame") {
          const d = kid(n, "graphic", "graphicData");
          const c = all(d, "chart")[0];
          if (c && at(c, "r:id")) out.push(box(f, await chart(from.rels.get(at(c, "r:id"))?.file ?? "", pg, f.w, f.h)));
          else if (kid(d, "tbl")) out.push(box(f, await table(kid(d, "tbl"), pg, from, f.w), ";overflow:visible"));
          else if (all(d, "relIds")[0]) {
            // SmartArt: PowerPoint keeps its drawing beside it.
            const art = await part(byType(from, "diagramDrawing") ?? ""), tree = all(art?.xml, "spTree")[0];
            if (art && tree) out.push(box(f, await draw(tree, art, pg, (q) => q, false, deep + 1)));
          }
          continue;
        }
        if (n.localName === "pic") {
          const b = kid(n, "blipFill"), blip = kid(b, "blip"), svg = all(blip, "svgBlip")[0];
          const u = (svg && (await src(from, at(svg, "r:embed")))) || (await src(from, at(blip, "r:embed"))), r = kid(b, "srcRect");
          const [l, t, rr, bb] = ["l", "t", "r", "b"].map((k) => num(r, k) / 100000), a = num(kid(blip, "alphaModFix"), "amt", 100000) / 100000;
          const kw = Math.max(0.01, 1 - l - rr), kh = Math.max(0.01, 1 - t - bb), geo = at(kid(sp, "prstGeom"), "prst"), ln = lineOf(kid(sp, "ln"), pg);
          const shape = geo === "ellipse" ? ";border-radius:50%" : /^round/.test(geo) ? `;border-radius:${r2(Math.min(f.w, f.h) * 0.12)}px` : "";
          out.push(box(f, u ? `<img src="${u}" alt="" style="left:${r2((-l / kw) * f.w)}px;top:${r2((-t / kh) * f.h)}px;width:${r2(f.w / kw)}px;height:${r2(f.h / kh)}px${a < 1 ? `;opacity:${r2(a)}` : ""}">` : "", `;overflow:hidden${shape}${ln ? `;outline:${r2(ln.w)}px solid ${ln.stroke}` : ""}`));
          continue;
        }
        if (!/^(sp|cxnSp)$/.test(n.localName)) continue;
        const style = kid(n, "style"), ref = (k: string) => { const q = kid(style, k); return q && at(q, "idx") !== "0" ? color(q, pg) : null; };
        const rf = ref("fillRef");
        const fill = (await fillOf(sp, pg, from)) ?? (await models.reduce<Promise<any>>(async (p, m) => (await p) ?? fillOf(kid(m, "spPr"), pg, (m === inL ? pg.layout : pg.master)!), Promise.resolve(null))) ?? (rf ? { css: css(rf), paint: css(rf), defs: "" } : { css: "none", paint: "none", defs: "" });
        const rl = ref("lnRef"), lnE = kid(sp, "ln"), ln = lnE || rl ? lineOf(lnE, pg, rl) : null;
        let shape = "";
        if (fill.paint !== "none" || ln) {
          const w = f.w, h = f.h, id = `m${++ids}`;
          const ends = ln && (ln.head || ln.tail) ? `<marker id="${id}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="${ln.w < 2 ? 7 : 4}" markerHeight="${ln.w < 2 ? 7 : 4}" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${ln.stroke}"/></marker>` : "";
          const paths = outline(sp, w, h).map((p) => `<path d="${p.d}" fill="${p.fill ? fill.paint : "none"}" fill-rule="evenodd"${ln && p.stroke ? ` stroke="${ln.stroke}" stroke-width="${r2(ln.w)}"${ln.dash ? ` stroke-dasharray="${ln.dash}"` : ""}${ln.head ? ` marker-start="url(#${id})"` : ""}${ln.tail ? ` marker-end="url(#${id})"` : ""}` : ""}/>`).join("");
          shape = `<svg width="${r2(Math.max(w, 1))}" height="${r2(Math.max(h, 1))}">${fill.defs || ends ? `<defs>${fill.defs}${ends}</defs>` : ""}${paths}</svg>`;
        }
        const tx = kid(n, "txBody");
        let words = "";
        if (tx && all(tx, "t").length) {
          const bodies = [kid(tx, "bodyPr"), ...models.map((m) => kid(m, "txBody", "bodyPr"))].filter(Boolean);
          const type = at(ph, "type") || (ph ? "body" : ""), styles = kid(pg.master?.xml, "txStyles"), kind = /title/i.test(type) && type !== "subTitle" ? "titleStyle" : ph && !/^(dt|ftr|sldNum)$/.test(type) ? "bodyStyle" : "otherStyle";
          const lists = [kid(tx, "lstStyle"), ...models.map((m) => kid(m, "txBody", "lstStyle")), kid(styles, kind), kid(pres.xml, "defaultTextStyle")];
          const shapeInk = color(kid(style, "fontRef"), pg);
          const t = bodyText(tx, pg, lists, bodies, { ink: shapeInk, color: { hex: pg.colors[pg.map.tx1 ?? "dk1"] ?? "000000", a: 1 }, align: "" });
          const inset = (k: string, d: number) => { const v = first(bodies, k); return r2((v === "" ? d : Number(v)) / PX); };
          const anchor = first(bodies, "anchor"), vert = first(bodies, "vert"), wrap = first(bodies, "wrap") !== "none", turn = vert === "vert270" ? 180 : 0;
          const s = [`padding:${inset("tIns", 45720)}px ${inset("rIns", 91440)}px ${inset("bIns", 45720)}px ${inset("lIns", 91440)}px`, `justify-content:${{ ctr: "center", b: "flex-end" }[anchor] ?? "flex-start"}`];
          if (!wrap) s.push("white-space:nowrap");
          if (/^(vert|vert270|eaVert)$/.test(vert)) s.push("writing-mode:vertical-rl", turn ? "transform:rotate(180deg)" : "");
          if (f.fv) s.push("transform:rotate(180deg)");
          words = `<div class="t${firstKid(bodies.slice(0, 1), "normAutofit") ? " fit" : ""}" style="${s.filter(Boolean).join(";")}">${t}</div>`;
        }
        if (!shape && !words) continue;
        // The drawing turns over, its words do not.
        const over = f.fh || f.fv ? `<div style="inset:0;transform:scale(${f.fh ? -1 : 1},${f.fv ? -1 : 1})">${shape}</div>` : shape;
        out.push(box(f, over + words, "", true));
      } catch { /* one strange shape does not hide the others */ }
    }
    return out.join("");
  };

  const slides: string[] = [], keys: string[] = [], looks: Deck["looks"] = [];
  for (const s of kids(kid(pres.xml, "sldIdLst"))) {
    const slide = await part(pres.rels.get(at(s, "r:id"))?.file ?? "");
    if (!slide) continue;
    const layout = await part(byType(slide, "slideLayout") ?? ""), master = await part(byType(layout, "slideMaster") ?? ""), theme = await part(byType(master, "theme") ?? "");
    const colors: Record<string, string> = {}, scheme = all(theme?.xml, "clrScheme")[0];
    for (const c of kids(scheme)) { const v = kids(c)[0]; const h = at(v, "lastClr") || at(v, "val"); colors[c.localName] = /^[0-9a-f]{6}$/i.test(h) ? h : "808080"; }
    const map: Record<string, string> = { bg1: "lt1", tx1: "dk1", bg2: "lt2", tx2: "dk2" };
    for (const m of [kid(master?.xml, "clrMap"), kid(layout?.xml, "clrMapOvr", "overrideClrMapping"), kid(slide.xml, "clrMapOvr", "overrideClrMapping")]) if (m) for (const a of Array.from(m.attributes) as any[]) map[a.name] = a.value;
    const face = (k: string) => at(all(theme?.xml, k)[0] ? kid(all(theme?.xml, k)[0], "latin") : null, "typeface") || "Segoe UI";
    const pg: Page = { slide, layout, master, colors, map, fonts: { major: face("majorFont"), minor: face("minorFont") } };
    let back = "#fff";
    for (const p of [slide, layout, master]) {
      const bg = kid(p?.xml, "cSld", "bg");
      if (!bg) continue;
      const f = await fillOf(kid(bg, "bgPr"), pg, p!), c = color(kid(bg, "bgRef"), pg);
      if (f && f.css !== "none") back = f.css; else if (c) back = css(c);
      break;
    }
    const shows = at(slide.xml, "showMasterSp") !== "0", same: Move = (f) => f;
    const parts = [shows && at(layout?.xml, "showMasterSp") !== "0" && master ? await draw(kid(master.xml, "cSld", "spTree"), master, pg, same, false) : "", shows && layout ? await draw(kid(layout.xml, "cSld", "spTree"), layout, pg, same, false) : "", await draw(kid(slide.xml, "cSld", "spTree"), slide, pg, same, true)];
    keys.push(at(s, "id"));
    looks.push({ back: /^#[0-9a-f]{6}$/i.test(back) ? back.slice(1) : back === "#fff" ? "FFFFFF" : undefined, accent: colors.accent1, ink: colors[map.tx1 ?? "dk1"] });
    slides.push(`<div class="s" style="width:${r2(W)}px;height:${r2(H)}px;background:${back}">${parts.join("")}</div>`);
  }
  return { width: r2(W), height: r2(H), slides, ids: keys, looks };
}

const STYLE = `:root{--f:'Segoe UI','Noto Sans Arabic','Noto Naskh Arabic',Tahoma,Arial,sans-serif}*{box-sizing:border-box}body{margin:0;font-family:var(--f)}
.s{position:relative;overflow:hidden;transform-origin:0 0}.s div,.s img{position:absolute}.s svg{position:absolute;left:0;top:0;overflow:visible}.s p{margin:0;overflow-wrap:break-word;unicode-bidi:plaintext}.s p[style*="direction"]{unicode-bidi:isolate}
.s .t{inset:0;display:flex;flex-direction:column}.s .t p{width:100%;flex:none}.s table{position:absolute;left:0;top:0;border-collapse:collapse;table-layout:fixed}.s td p{position:static}`;
export const SLIDE_STYLE = STYLE;
/** Text that is taller than its box although the file says that it fits (another font on this computer): a little smaller. */
const FIT = `function fit(root){for(const t of root.querySelectorAll('.t')){const over=()=>t.scrollHeight>t.clientHeight+2;if(!t.classList.contains('fit')||!over())continue;const f=[...t.querySelectorAll('span,p')].map(e=>[e,parseFloat(e.style.fontSize)]).filter(x=>x[1]);for(let k=.96;k>.5&&over();k-=.04)for(const[e,z]of f)e.style.fontSize=z*k+'px'}}fit(document);`;
export const SLIDE_FIT = FIT;

/** The page of the side panel: the slides one under the other, a small box above each one to change it, and full screen to present them. */
export function deckPage(d: Deck, title: string, undo = 0): string {
  const data = JSON.stringify({ ids: d.ids, slides: d.slides, undo }).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}
body{background:#e9e4dc;color:#4a4540}#a{padding:14px 18px 64px;max-width:1240px;margin:auto}.w{position:relative;overflow:hidden;border-radius:6px;box-shadow:0 1px 2px #0002,0 6px 20px #0001;background:#fff;cursor:pointer}figure{margin:0 0 22px}
.e{display:flex;align-items:center;gap:4px;height:30px;margin-bottom:7px;padding:0 3px 0 10px;border-radius:8px;background:#fffdf9;border:1px solid #d6cec2;font-size:12.5px}.e:focus-within{border-color:#5c8374;box-shadow:0 0 0 2px #5c837433}
.e b{font-weight:600;font-variant-numeric:tabular-nums;color:#6f675d;margin-inline-end:4px}.e input[type=text]{flex:1;min-width:0;border:0;outline:0;background:none;font:inherit;color:#26221e;height:100%}.e input::placeholder{color:#7d756a}
.e button{border:0;background:none;color:#5b544b;width:24px;height:24px;border-radius:6px;display:grid;place-items:center;cursor:pointer;flex:none;padding:0}.e button[hidden]{display:none}.e button:hover{background:#ece6db}.e button:focus-visible,#k button:focus-visible{outline:2px solid #5c8374}.e .g{background:#5c8374;color:#fff}.e .g:hover{background:#4a6d5f}.e .g:disabled{background:none;color:#a39b8f}
.e i{font-style:normal;max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:#e3ece7;border-radius:5px;padding:2px 7px;cursor:pointer;flex:none}
.m{display:none;font-size:12px;line-height:1.45;margin:-2px 2px 7px;unicode-bidi:plaintext;overflow-wrap:anywhere}.m.x{display:block;color:#a4341f}.m.o{display:block;color:#6f675d}
.e.r input[type=text]{color:transparent;background:linear-gradient(90deg,#8d8579 30%,#26221e 50%,#8d8579 70%) 0 0/200% 100%;-webkit-background-clip:text;background-clip:text;animation:l 1.4s linear infinite;-webkit-text-fill-color:transparent}@keyframes l{from{background-position:200% 0}to{background-position:0 0}}figure.r .w{opacity:.55;transition:opacity .3s}figure.n .w{animation:n 1.1s}@keyframes n{from{box-shadow:0 0 0 3px #5c8374}}
@media(prefers-reduced-motion:reduce){.e.r input[type=text],figure.n .w{animation:none}}
#k{position:fixed;right:18px;bottom:14px;display:flex;gap:8px}#k button{border:0;border-radius:8px;background:#26221e;color:#fff;font:600 13px var(--f);padding:10px 16px;cursor:pointer;box-shadow:0 4px 14px #0003}#k #u{background:#fffdf9;color:#26221e;border:1px solid #d6cec2}#u[hidden]{display:none}
body.p{background:#000;overflow:hidden}body.p #a{padding:0;max-width:none}body.p figure{display:none;margin:0;position:fixed;inset:0}body.p figure.on{display:grid;place-items:center}body.p .e,body.p .m,body.p #k{display:none}body.p .w{border-radius:0;box-shadow:none}body.alone .e{display:none}</style></head>
<body><main id="a"></main><div id="k"><button id="u" hidden>Undo</button><button id="b">Present</button></div>
<script>const W=${d.width},H=${d.height},B=document.body,a=document.getElementById('a'),U=document.getElementById('u');let F=[],at=0,D=${data};
${FIT}
const I={send:'M8 13V3M3.5 7.5 8 3l4.5 4.5',stop:'M4 4h8v8H4z',clip:'M13.6 7.4 8 13a3.4 3.4 0 0 1-4.8-4.8l5.9-5.9a2.3 2.3 0 0 1 3.2 3.2l-5.9 5.9a1.1 1.1 0 0 1-1.6-1.6L10 4.6'};
const icon=(b,n)=>{b.innerHTML='<svg width="14" height="14" viewBox="0 0 16 16" fill="'+(n==='stop'?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(n==='clip'?1.3:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+I[n]+'"/></svg>'};
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e};
const up=m=>parent.postMessage({nabih:'slides',...m},'*');if(parent===window)B.classList.add('alone');
function make(id){const f=el('figure'),e=el('div','e'),n=el('b'),t=el('input'),c=el('button'),g=el('button','g'),h=el('input'),m=el('div','m'),w=el('div','w');
t.type='text';t.dir='auto';t.placeholder='Change this slide: design or data…';t.maxLength=2000;h.type='file';h.hidden=true;h.multiple=true;h.accept='.xlsx,.xls,.xlsm,.ods,.csv,.docx,.pdf,.txt,.png,.jpg,.jpeg,.svg,.webp';c.title='Use a file (Excel, Word, PDF, picture)';c.setAttribute('aria-label',c.title);icon(c,'clip');icon(g,'send');
e.append(n,t,h,c,g);f.append(e,m,w);Object.assign(f,{key:id,w,n,t,m,files:[],busy:false,was:''});
const ready=()=>{g.disabled=!f.busy&&!t.value.trim();g.title=f.busy?'Stop':'Change the slide';g.setAttribute('aria-label',g.title)};
f.say=x=>{t.value=x};f.end=(x,bad)=>{f.busy=false;e.classList.remove('r');f.classList.remove('r');t.readOnly=false;icon(g,'send');c.hidden=false;t.value=bad?f.was:'';if(!bad){f.files=[];chips()}m.className='m'+(x?bad?' x':' o':'');m.textContent=x||'';ready()};
const chips=()=>{e.querySelectorAll('i').forEach(x=>x.remove());f.files.forEach((q,i)=>{const s=el('i','',q.name);s.title='Remove '+q.name;s.onclick=()=>{if(f.busy)return;f.files.splice(i,1);chips()};e.insertBefore(s,t)})};
const go=()=>{if(f.busy)return up({stop:id});const p=t.value.trim();if(!p)return;f.busy=true;f.was=p;m.className='m';e.classList.add('r');f.classList.add('r');t.readOnly=true;icon(g,'stop');c.hidden=true;t.value='Reading the slide…';ready();up({edit:id,prompt:p,files:f.files})};
c.onclick=()=>h.click();h.onchange=()=>{f.files=[...f.files,...h.files].slice(0,4);h.value='';chips();t.focus()};
t.oninput=ready;t.onkeydown=k=>{k.stopPropagation();if(k.key==='Enter'&&!k.isComposing&&!f.busy){k.preventDefault();go()}};g.onclick=go;ready();w.onanimationend=()=>f.classList.remove('n');
w.onclick=()=>{const i=F.indexOf(f);B.classList.contains('p')?(at===F.length-1?stop():show(at+1)):start(i)};return f}
function draw(mark){const old=new Map(F.map(f=>[f.key,f]));F=D.ids.map(id=>old.get(id)||make(id));
for(const f of old.values())if(!F.includes(f))f.remove();
F.forEach((f,i)=>{if(a.children[i]!==f)a.insertBefore(f,a.children[i]||null);f.n.textContent=(i+1)+' / '+F.length;if(f.html!==D.slides[i]){f.html=D.slides[i];f.w.innerHTML=f.html;fit(f.w);if(mark){f.classList.remove('n');void f.offsetWidth;f.classList.add('n')}}});
if(!F.length)a.textContent='No slides';U.hidden=!D.undo;size()}
function size(){const p=B.classList.contains('p');for(const f of F){const w=f.w,k=p?Math.min(innerWidth/W,innerHeight/H):Math.min(f.clientWidth||a.clientWidth-36,1204)/W;w.style.width=W*k+'px';w.style.height=H*k+'px';w.firstChild.style.transform='scale('+k+')'}}
function show(i){at=Math.max(0,Math.min(F.length-1,i));F.forEach((f,k)=>f.classList.toggle('on',k===at))}
function start(i){show(i);B.classList.add('p');size();document.documentElement.requestFullscreen?.().catch(()=>{})}
function stop(){if(!B.classList.contains('p'))return;B.classList.remove('p');size();F[at]?.scrollIntoView({block:'center'});if(document.fullscreenElement)document.exitFullscreen()}
document.getElementById('b').onclick=()=>start(at);U.onclick=()=>{U.disabled=true;up({undo:1})};
addEventListener('message',v=>{if(v.source!==parent)return;const q=v.data||{};if(q.nabih!=='slides')return;const f=F.find(x=>x.key===q.id);
if(q.deck){D=q.deck;draw(true)}if(q.status&&f?.busy)f.say(q.status);if(q.done&&f)f.end(q.done===true?'':q.done);if(q.error&&f)f.end(q.error,true);U.disabled=false;
if(q.show&&q.show!==q.id)F.find(x=>x.key===q.show)?.scrollIntoView({block:'center',behavior:'smooth'})});
addEventListener('keydown',e=>{if(!B.classList.contains('p'))return;if(e.key==='Escape')stop();else if(/^(ArrowRight|ArrowDown|PageDown| |Enter)$/.test(e.key)){e.preventDefault();show(at+1)}else if(/^(ArrowLeft|ArrowUp|PageUp|Backspace)$/.test(e.key)){e.preventDefault();show(at-1)}});
document.addEventListener('fullscreenchange',()=>document.fullscreenElement?size():stop());addEventListener('resize',size);draw();F[(/#slide=(\\d+)/.exec(location.hash)||[])[1]-1]?.scrollIntoView({block:'center'});</script></body></html>`;
}
/** For the PDF: one page for each slide. */
export const deckPrint = (d: Deck, title: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${STYLE}@page{size:${d.width}px ${d.height}px;margin:0}.s{break-after:page;-webkit-print-color-adjust:exact;print-color-adjust:exact}.s:last-of-type{break-after:auto}</style></head><body>${d.slides.join("")}<script>${FIT}</script></body></html>`;

/** A picture inside the page itself. */
export const inline = (b: Buffer, ext: string) => `data:image/${ext === "jpg" ? "jpeg" : ext === "svg" ? "svg+xml" : ext};base64,${b.toString("base64")}`;
