/** Colours by name (English, French, Arabic, Darija), #hex or rgb(). */
import { createRequire } from "module";

const NAMES: Record<string, string> = {
  "احمر": "red", "حمر": "red", "حمراء": "red", rouge: "red", "ازرق": "blue", "زرق": "blue", "زرقاء": "blue", bleu: "blue",
  "اخضر": "green", "خضر": "green", "خضراء": "green", vert: "green", "اصفر": "gold", "صفر": "gold", "صفراء": "gold", jaune: "gold",
  "برتقالي": "darkorange", "ليموني": "darkorange", "بنفسجي": "purple", violet: "purple", mauve: "purple", "وردي": "hotpink", rose: "hotpink",
  "اسود": "black", "كحل": "black", "سوداء": "black", noir: "black", "ابيض": "white", "بيض": "white", "بيضاء": "white", blanc: "white",
  "رمادي": "gray", gris: "gray", "بني": "saddlebrown", "قهوي": "saddlebrown", marron: "saddlebrown", "ذهبي": "goldenrod",
};

/** A safe CSS colour; undefined if not a colour. */
export function cssColor(v: unknown): string | undefined {
  const s = String(v ?? "").trim().toLowerCase();
  if (!s) return undefined;
  const ar = s.replace(/[أإآ]/g, "ا").replace(/^ال/, "");
  if (NAMES[ar]) return NAMES[ar];
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(s) || /^[a-z]{3,22}$/.test(s) || /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(s)) return s;
  return undefined;
}

/** A colour, always as #rrggbb ("orange", "dark blue", "برتقالي", "rgb(…)"): Office files know nothing else. */
export function hexColor(v: unknown): string | undefined {
  const raw = String(v ?? "").trim();
  const c = cssColor(raw) ?? cssColor(raw.replace(/[\s_-]+/g, "")) ?? raw.toLowerCase().replace(/[\s_-]+/g, "");
  const { createCanvas } = createRequire(import.meta.url)("@napi-rs/canvas");
  const g = createCanvas(1, 1).getContext("2d");
  // Drawn, then read back: a word that is no colour leaves the one before.
  const [a, b] = ["#010203", "#040506"].map((start) => {
    g.fillStyle = start;
    try { g.fillStyle = c; } catch { /* not a colour */ }
    g.fillRect(0, 0, 1, 1);
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3).map((x: number) => x.toString(16).padStart(2, "0")).join("");
  });
  return a === b ? `#${a}` : undefined;
}
