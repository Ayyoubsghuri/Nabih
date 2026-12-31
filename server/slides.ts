/**
 * The design of the PowerPoint files: one system for all the looks. Open pages with thin rules, one colour used little,
 * large figures, cards of one kind, the words close to what they explain. Everything is made of real PowerPoint shapes,
 * texts, tables and charts, so that the user can change it.
 */
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./config.ts";

const AR = /[\u0600-\u06ff]/;
let W = 13.333;
const H = 7.5;
/** Edges of the page: where the thin lines are. */
const X0 = 0.55;
let X1 = W - 0.55;

export interface Look { page: string; ink: string; soft: string; line: string; blue: string; card: string; dark: boolean; green?: boolean; /** Colour of the headings. */ title?: string; /** Size of the texts, 1 = as designed. */ size?: number; /** In the presentation of someone else: its own background, no number, no capitals. */ plain?: boolean;
  /** One of the styles of data/design/styles.json. */ style?: Style }
/** A style: its colours, the font of its titles, its corners and what is drawn behind. */
export interface Style {
  id: string; name: string; for: string; page: string; to: string; ink: string; soft: string; line: string; card: string; edge: string; accent: string; ramp: string[]; round: number; font: string; art: string; dark: boolean;
  stops?: string[]; glow?: Array<{ x: number; y: number; color: string; opacity: number }>;
}
let styleList: Record<string, Style> | null = null;
export function stylesOf(): Record<string, Style> {
  if (styleList) return styleList;
  try {
    const all = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "design", "styles.json"), "utf-8")).styles as Record<string, Omit<Style, "id">>;
    styleList = Object.fromEntries(Object.entries(all).map(([id, s]) => [id, { id, ...s }]));
  } catch {
    styleList = {};
  }
  return styleList;
}
/** "dark tech", "Dark_Tech", "Bauhaus style" → the name of the style. */
export function styleNamed(v: unknown): string | undefined {
  const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\b(style|theme|look|design)\b/g, "").replace(/\s+/g, " ").trim(), q = flat(String(v ?? ""));
  if (!q) return undefined;
  return Object.values(stylesOf()).find((s) => flat(s.id) === q || flat(s.name) === q)?.id;
}
/** What the user asked for one slide. */
export interface Touch { background?: string; text?: string; title?: string; size?: number }
export const blend = (a: string, b: string, k: number) => [0, 2, 4].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("");
const bright = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).reduce((n, v, i) => n + v * [0.3, 0.59, 0.11][i], 0);
export function lookOf(theme?: string, accent?: string, touch: Touch = {}): Look {
  const L = baseLook(theme, accent);
  if (touch.background) {
    const page = touch.background.replace("#", "").toUpperCase(), dark = bright(page) < 0.5, ink = dark ? "F4F4F1" : "2B2B2B";
    Object.assign(L, { page, dark, ink, soft: blend(ink, page, 0.35).toUpperCase(), line: blend(page, ink, 0.22).toUpperCase(), card: dark ? blend(page, "FFFFFF", 0.09).toUpperCase() : "FFFFFF" });
    // Blocks of the colour of the page would not be seen.
    if (Math.abs(bright(L.blue) - bright(page)) < 0.08) L.blue = blend(L.blue, dark ? "FFFFFF" : "000000", 0.3).toUpperCase();
  }
  if (touch.text) L.ink = touch.text.replace("#", "").toUpperCase();
  if (touch.title) L.title = touch.title.replace("#", "").toUpperCase();
  if (touch.size) L.size = Math.min(1.8, Math.max(0.5, touch.size));
  return L;
}
function baseLook(theme?: string, accent?: string): Look {
  const blue = (accent ?? (theme === "dark" ? "#6fa8dc" : "#1f4e8c")).replace("#", "").toUpperCase();
  const style = theme ? stylesOf()[theme] : undefined;
  if (style) return { page: style.page, ink: style.ink, soft: style.soft, line: style.line, blue: accent ? blue : style.accent, card: style.card, dark: style.dark, green: true, style: accent ? { ...style, accent: blue, ramp: [blue, ...style.ramp.slice(1)] } : style };
  if (theme === "green") return { page: "FBF8F4", ink: "333333", soft: "6B7570", line: "D5DDD8", blue: accent ? blue : "2F6B57", card: "FFFFFF", dark: false, green: true };
  return theme === "dark"
    ? { page: "121417", ink: "F3F4F6", soft: "9BA1AA", line: "343941", blue, card: "1B1E23", dark: true, green: true }
    : { page: "FFFFFF", ink: "14233A", soft: "5E6B7E", line: "D8DEE8", blue, card: "F6F8FB", dark: false, green: true };
}

/** For a model of this computer, Nabih chooses the look from the subject, as the guide of the styles says. Only clear subjects: all others get the green one. */
const SUBJECTS: Array<[string, RegExp]> = [
  ["medical_pulse", /\b(medic(al|ine)|m[ée]decine|m[ée]dical\w*|hospitals?|h[ôo]pital|patients?|diabet\w*|cancer|vaccin\w*|disease|maladies?|nurs(e|ing)|pharmac\w*)\b|طب|مستشفى|مرض|الصحة/i],
  ["kindergarten_pop", /\b(kindergarten|for (kids|children)|kids|preschool|maternelle|pour (les )?enfants)\b|للأطفال|روضة/i],
  ["dark_tech", /\b(artificial intelligence|AI|IA|intelligence artificielle|machine learning|software|programming|cyber ?security|cybers[ée]curit[ée]|cloud computing|blockchain|data science|logiciels?)\b|الذكاء الاصطناعي|البرمجة|الأمن السيبراني/],
  ["cyberpunk_neon", /\b(video games?|jeux vid[ée]o|esports?|gaming)\b|ألعاب الفيديو/i],
  ["champagne_gold", /\b(wedding|mariage|award ceremony|remise des prix)\b|زفاف|عرس/i],
  ["earth_concrete", /\b(architecture|construction|civil engineering|g[ée]nie civil|urbanisme|bridges?)\b|العمارة|البناء/i],
  ["safari_savanna", /\b(safari|wildlife|travel guide|voyage|desert trip|road trip)\b|السفر|رحلة/i],
  ["botanic_forest", /\b(forests?|for[êe]ts?|biodiversity|biodiversit[ée]|climate change|changement climatique|deforestation)\b|الغابات|التنوع البيولوجي|تغير المناخ/i],
  ["fresh_green", /\b(nutrition|healthy (food|eating)|organic food|agricultur\w*|farming|vegetables?|alimentation)\b|التغذية|الفلاحة|الزراعة/i],
  ["sakura_wabi", /\b(japan(ese)?|japon(ais)?)\b|اليابان/i],
  ["noir_film", /\b(cinema|cin[ée]ma|film history|photograph(y|ers?)|photographie)\b|السينما|التصوير الفوتوغرافي/i],
  ["luxury_purple", /\b(luxury|luxe|jewel\w*|haute couture|perfumes?|parfums?)\b|الفخامة|المجوهرات|العطور/i],
  ["candy_pastel", /\b(cakes?|pastry|p[âa]tisserie|sweets|desserts?)\b|الحلويات/i],
  ["vibrant_rainbow", /\b(marketing campaign|social media|r[ée]seaux sociaux|festival)\b|وسائل التواصل|مهرجان/i],
  ["xiaomi_orange", /\b(product launch|lancement (de|d'un) produit|electric cars?|smartphones?)\b|إطلاق منتج/i],
  ["ember", /\b(start-?ups?|pitch deck|investors?)\b|شركة ناشئة/i],
];
/** The style the user names: "in bauhaus style", "theme black and gold", "dark tech". A single common word counts only next to style, theme, look or design. */
function namedStyle(asked: string): string | undefined {
  const t = ` ${asked.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return Object.values(stylesOf()).find((s) => [s.id, s.name].some((n) => {
    const w = n.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    return (/^(dark_tech|cyberpunk_neon|bauhaus_block|liquid_glass|kindergarten_pop|luxury_purple|chrome_y2k|retro_70s)$/.test(s.id) && n === s.id && t.includes(` ${w} `))
      || new RegExp(` ${w} (style|theme|look|design) | (style|theme|look|design) (is |of |like )?${w} `).test(t);
  }))?.id;
}
export function subjectStyle(asked: string): string | undefined {
  const last = asked.split("\n").pop() ?? "";
  if (/\b(green|vert)\b|أخضر/i.test(last)) return undefined;
  const id = namedStyle(last) ?? SUBJECTS.find(([, re]) => re.test(last))?.[0];
  return id && stylesOf()[id] ? id : undefined;
}
/** The design and the colour follow the words of the user, then the subject, not a choice of the model: without them, the green one. */
export function askedLook(args: Record<string, unknown>, asked: string): Record<string, unknown> {
  const { theme: _t, accent, ...rest } = args;
  const dark = /\bdark\b|\bsombres?\b|\bblack (theme|design|background|slides?)|\bfond noir\b|داكن|غامق|(خلفية|تصميم) (سوداء|أسود)/i.test(asked), blue = /\bblue\b|\bbleue?s?\b|[أا]?زرقا?ء?(?![\u0600-\u06ff])/i.test(asked);
  const style = namedStyle(asked.split("\n").pop() ?? "") ?? (dark || blue ? undefined : subjectStyle(asked));
  const colour = /#[0-9a-f]{3,6}\b|\b(colou?rs?|couleurs?|red|orange|yellow|purple|violet|pink|brown|gold|rouge|jaune|rose|marron|dor[ée]e?)\b|لون|ألوان|[أا]حمر|برتقالي|[أا]صفر|بنفسجي|وردي|ذهبي/i.test(asked);
  return { ...rest, ...(style ? { theme: style } : dark ? { theme: "dark" } : blue ? { theme: "blue" } : {}), ...(accent && colour ? { accent } : {}) };
}

/** The user says themselves how it must look: nothing to choose. */
export function saysLook(asked: string): boolean {
  const last = asked.split("\n").pop() ?? "";
  if (namedStyle(last)) return true;
  const colour = /#[0-9a-f]{3,6}\b|\b(dark|light|black|white|gr[ae]y|blue|green|red|orange|yellow|purple|violet|pink|brown|gold|sombre|clair|noir|blanc|gris|bleue?|vert|rouge|jaune|rose|marron|dor[ée]e?)\b|داكن|غامق|فاتح|[أا]?زرقا?ء?|[أا]?خضرا?ء?|[أا]حمر|برتقالي|[أا]صفر|بنفسجي|وردي|ذهبي|[أا]سود|سوداء|[أا]بيض|بيضاء/i;
  return colour.test(last) && /\b(colou?rs?|couleurs?|theme|th[èe]me|style|design|look|background|fond|mode)\b|لون|ألوان|خلفية|تصميم|قالب/i.test(last);
}

/** A model of an API chooses the look for the subject; a style the user names is still the one that is used. */
export function apiLook(args: Record<string, unknown>, asked: string): Record<string, unknown> {
  const last = asked.split("\n").pop() ?? "";
  const named = Object.keys(stylesOf()).find((id) => id.includes("_") && new RegExp(`\\b${id.replace(/_/g, "[ _-]")}\\b`, "i").test(last));
  return named ? { ...args, theme: named } : args;
}

export interface Picture { data: string; w: number; h: number; /** A photo: it may be cut to fill its place. */ photo?: boolean }
export interface Slide {
  title: string; subtitle?: string; label?: string; bullets: string[]; layout?: string; notes?: string; /** Where its facts come from, in small letters at the foot. */ source?: string;
  table?: { columns: string[]; rows: unknown[][] }; img?: Picture | null;
  /** Two or three things side by side. */ compare?: Array<{ title: string; points: string[] }>;
  chart?: { type: string; data: Array<{ label: string; value: number }> };
}

const bare = (s: string) => s.replace(/\*\*|__/g, "").replace(/^\s*(?:[-*•▪◦–]|\d{1,2}[.)])\s+/, "").trim();
/** Text dark enough on the blue chosen by the user? */
const onColor = (hex: string) => {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.3 * r + 0.59 * g + 0.11 * b > 0.72 ? "0B0B0B" : "FFFFFF";
};

/** The ground of the first page of the designs without a drawing: their colour, and two large quiet curves on the side. */
export function houseGround(ground: string, dark: boolean, accent: string) {
  const to = blend(ground, "000000", dark ? 0.35 : 0.28), c = dark ? accent : "FFFFFF";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 1080" width="1920" height="1080"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#${ground}"/><stop offset="1" stop-color="#${to}"/></linearGradient></defs><rect width="1920" height="1080" fill="url(#g)"/><circle cx="1920" cy="1080" r="820" fill="#${c}" fill-opacity="${dark ? 0.07 : 0.05}"/><circle cx="1920" cy="1080" r="500" fill="#${c}" fill-opacity="${dark ? 0.1 : 0.07}"/></svg>`;
}

/** Black or white, whichever is read best on this colour. */
const readable = (hex: string) => {
  const v = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)), l = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  return 1.05 / (l + 0.05) >= 3.4 ? "FFFFFF" : "140A06";
};
/** What is behind the pages of a style: quiet on a page, stronger on the cover. */
export function styleGround(st: Style, cover: boolean): string {
  const W = 1920, H = 1080, k = cover ? 1 : 0.42, A = st.accent, B = st.ramp[1] ?? A, defs: string[] = [], out: string[] = [];
  const spot = (x: number, y: number, r: number, color: string, o: number, ry = r) => {
    const id = `g${defs.length}`;
    defs.push(`<radialGradient id="${id}"><stop offset="0" stop-color="#${color}" stop-opacity="${(o * k).toFixed(3)}"/><stop offset="1" stop-color="#${color}" stop-opacity="0"/></radialGradient>`);
    out.push(`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${ry}" fill="url(#${id})"/>`);
  };
  // The same drawing every time: no chance in it.
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const stops = st.stops ?? [st.page, st.to];
  const ground = `<linearGradient id="bg" x1="0" y1="0" x2="${st.stops ? 1 : 0.25}" y2="1">${stops.map((c, i) => `<stop offset="${i / (stops.length - 1)}" stop-color="#${cover ? c : blend(st.page, c, st.stops ? 0.35 : 0.6)}"/>`).join("")}</linearGradient>`;
  for (const g of st.glow ?? []) spot((g.x * W) / 100, (g.y * H) / 100, 780, g.color, g.opacity * 0.8);
  const line = (d: string, color: string, w: number, o: number) => out.push(`<path d="${d}" fill="none" stroke="#${color}" stroke-width="${w}" stroke-opacity="${(o * k).toFixed(3)}"/>`);
  switch (st.art) {
    case "dots":
      for (let x = 60; x < W; x += 60) for (let y = 60; y < H; y += 60) out.push(`<circle cx="${x}" cy="${y}" r="1.6" fill="#${st.ink}" fill-opacity="${cover ? 0.13 : 0.06}"/>`);
      if (!st.glow) spot(W * 0.8, H * 0.2, 800, A, 0.3);
      break;
    case "glow": spot(W * 0.72, H * 1.05, 900, A, 0.5, 620); break;
    case "lines":
      for (let y = 0; y < H; y += 6) out.push(`<rect y="${y}" width="${W}" height="1.5" fill="#${st.ink}" fill-opacity="${cover ? 0.04 : 0.022}"/>`);
      spot(W * 0.92, H * 0.1, 700, B, 0.4), spot(W * 0.05, H, 700, A, 0.28);
      if (cover) line(`M0 ${H - 42}H${W}`, A, 3, 0.9), line(`M0 ${H - 30}H${W * 0.62}`, B, 3, 0.9);
      break;
    case "stars":
      for (let i = 0; i < 260; i++) out.push(`<circle cx="${(next() * W).toFixed(0)}" cy="${(next() * H).toFixed(0)}" r="${(0.6 + next() * 1.8).toFixed(1)}" fill="#${st.ink}" fill-opacity="${((0.15 + next() * 0.5) * k).toFixed(2)}"/>`);
      if (cover) for (let i = 0; i < 9; i++) line(`M0 ${(H * 0.72 + i * i * 5).toFixed(0)}H${W}`, B, 1.5, 0.5);
      if (cover) for (let i = -9; i < 10; i++) line(`M${W / 2 + i * 40} ${H * 0.72}L${W / 2 + i * 330} ${H}`, B, 1.5, 0.5);
      break;
    case "frame":
      out.push(`<rect x="36" y="36" width="${W - 72}" height="${H - 72}" fill="none" stroke="#${A}" stroke-opacity="${cover ? 0.9 : 0.35}" stroke-width="2"/>`);
      if (cover) out.push(`<rect x="50" y="50" width="${W - 100}" height="${H - 100}" fill="none" stroke="#${A}" stroke-opacity=".45" stroke-width="1"/>`);
      break;
    case "soft": spot(W * 0.95, H * 0.05, 900, A, 0.2), spot(W * 0.05, H, 760, B, 0.13); if (cover) out.push(`<path d="M${W} ${H * 0.35}C${W * 0.8} ${H * 0.5} ${W * 0.86} ${H * 0.8} ${W * 0.62} ${H}H${W}Z" fill="#${A}" fill-opacity=".12"/>`); break;
    case "rule":
      if (cover) out.push(`<rect x="${W - 460}" width="460" height="${H}" fill="#${A}"/>`, `<rect x="${W - 484}" width="8" height="${H}" fill="#${A}" fill-opacity=".45"/>`);
      else out.push(`<rect x="0" y="0" width="12" height="${H}" fill="#${A}" fill-opacity=".8"/>`);
      break;
    case "pulse": {
      if (!cover) break;
      const y = cover ? H * 0.72 : H - 26, s = cover ? 1 : 0.22;
      line(`M${cover ? W * 0.6 : 0} ${y}H${W * (cover ? 0.72 : 0.52)}l${30 * s}-${40 * s} ${30 * s} ${40 * s}h${40 * s}l${26 * s}-${190 * s} ${40 * s} ${290 * s} ${34 * s}-${150 * s} ${22 * s} ${50 * s}H${W}`, A, cover ? 6 : 3, cover ? 0.9 : 1.4);
      spot(W * 0.9, H * 0.1, 700, B, 0.22);
      break;
    }
    case "blocks": if (cover) for (const [x, y, w, h, o] of [[1500, 0, 420, 300, 0.1], [1680, 300, 240, 480, 0.06], [1260, 780, 660, 300, 0.08]]) out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#${st.ink}" fill-opacity="${(o * k).toFixed(3)}"/>`); if (cover) out.push(`<rect x="1680" y="780" width="240" height="300" fill="#${A}"/>`); break;
    case "orbs": spot(W * 0.88, H * 0.12, 520, "FFFFFF", 0.4), spot(W * 0.1, H * 0.95, 620, "FFFFFF", 0.22); if (cover) out.push(`<circle cx="${W * 0.86}" cy="${H * 0.62}" r="210" fill="#FFFFFF" fill-opacity=".16" stroke="#FFFFFF" stroke-opacity=".5" stroke-width="2"/>`, `<circle cx="${W * 0.72}" cy="${H * 0.86}" r="90" fill="#FFFFFF" fill-opacity=".14" stroke="#FFFFFF" stroke-opacity=".4" stroke-width="2"/>`); break;
    case "bubbles": if (cover) [[0.93, 0.12, 170], [0.82, 0.02, 90], [0.98, 0.42, 80], [0.03, cover ? 1.09 : 0.97, 150], [0.72, 1.03, 80], [0.9, 0.95, 120]].forEach(([x, y, r], i) => out.push(`<circle cx="${W * x}" cy="${H * y}" r="${r * (cover ? 1.25 : 0.7)}" fill="#${st.ramp[i % st.ramp.length]}" fill-opacity="${cover ? 0.55 : 0.28}"/>`)); break;
    case "shapes":
      if (cover) out.push(`<rect x="1440" y="0" width="480" height="540" fill="#${A}"/>`, `<circle cx="1440" cy="810" r="270" fill="#${B}"/>`, `<path d="M1440 540H1920V1080Z" fill="#FFD60A"/>`);
      break;
    case "sun": if (cover) out.push(`<circle cx="${W * 0.87}" cy="${H * (cover ? 0.42 : 0.1)}" r="${cover ? 250 : 120}" fill="#${A}" fill-opacity="${cover ? 0.85 : 0.13}"/>`); if (cover) [0, 1, 2].forEach((i) => line(`M${W * 0.55} ${H * 0.86 + i * 34}C${W * 0.68} ${H * 0.8 + i * 34} ${W * 0.8} ${H * 0.93 + i * 34} ${W} ${H * 0.84 + i * 34}`, st.ink, 2, 0.3)); break;
    case "hills": spot(W * 0.8, H * 0.35, 420, A, 0.5); [0.8, 0.87, 0.94].forEach((y, i) => out.push(`<path d="M0 ${H * (y + (cover ? 0 : 0.07))}C${W * 0.25} ${H * (y - 0.12 + i * 0.03)} ${W * 0.45} ${H * (y + 0.06)} ${W * 0.65} ${H * (y - 0.05)}S${W * 0.9} ${H * (y - 0.1)} ${W} ${H * y}V${H}H0Z" fill="#${st.dark ? st.ramp[2] ?? A : B}" fill-opacity="${((0.13 + i * 0.09) * k).toFixed(3)}"/>`)); break;
    case "stripes": if (cover) st.ramp.slice(0, 4).forEach((c, i) => line(`M${W * 0.72 + i * 58} ${H + 40}V${H * 0.72}C${W * 0.72 + i * 58} ${H * 0.35 + i * 30} ${W * 0.84} ${H * 0.2 + i * 58} ${W + 60} ${H * 0.2 + i * 58}`, c, 56, cover ? 0.95 : 0.3)); break;
    case "band": out.push(`<rect width="${W}" height="${cover ? 34 : 12}" fill="#${A}"/>`, `<rect y="${cover ? 34 : 12}" width="${W}" height="${cover ? 8 : 3}" fill="#${B}"/>`); if (cover) out.push(`<rect y="${H - 42}" width="${W}" height="42" fill="#${A}"/>`); break;
    case "ember":
      if (cover) {
        defs.push(`<linearGradient id="fire" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF8A12"/><stop offset=".3" stop-color="#F4570C"/><stop offset=".55" stop-color="#A31606"/><stop offset=".8" stop-color="#2A0603"/><stop offset="1" stop-color="#0B0504"/></linearGradient>`, `<radialGradient id="pit" cx=".18" cy="1.02" r=".98"><stop offset="0" stop-color="#050202"/><stop offset=".62" stop-color="#050202" stop-opacity=".94"/><stop offset="1" stop-color="#050202" stop-opacity="0"/></radialGradient>`,
          `<radialGradient id="orb" cx=".62" cy=".36" r=".75"><stop offset="0" stop-color="#FFF3D9"/><stop offset=".28" stop-color="#FFC06A"/><stop offset=".6" stop-color="#C44A08"/><stop offset="1" stop-color="#2B0702"/></radialGradient>`);
        out.push(`<rect width="${W}" height="${H}" fill="url(#fire)"/><rect width="${W}" height="${H}" fill="url(#pit)"/>`);
        spot(W * 0.83, H * 0.5, 430, "FFB45A", 0.5);
        out.push(`<circle cx="${W * 0.83}" cy="${H * 0.5}" r="215" fill="url(#orb)" stroke="#FFDDA8" stroke-opacity=".8" stroke-width="3"/>`);
      } else spot(W * 0.5, H * 1.12, 1300, "D9260B", 1.05, 420), spot(W, -40, 700, "FF7A1A", 0.6, 380);
      break;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${ground}${defs.join("")}</defs><rect width="${W}" height="${H}" fill="url(#bg)"/>${out.join("")}</svg>`;
}

/** "Population: 315 000 inhabitants" → its two parts. */
export function parted(b: string): { head: string; body: string } | null {
  const s = bare(b);
  const m = /^(.{2,42}?)\s*(?::|：|\s[–—-]\s)\s*(.+)$/s.exec(s);
  return m && !/https?$/i.test(m[1]) && !/^\d{1,2}$/.test(m[1].trim()) ? { head: m[1].trim(), body: m[2].trim() } : null;
}
/** A line that is a figure: "82% of the services", "Total: 128 400", "128 400 files". */
export function figureOf(b: string): { value: string; text: string; pct: number | null } | null {
  const s = bare(b);
  const num = String.raw`[-+~≈]?[$€£]?\d{1,3}(?:[ \u00a0\u202f,.]\d{3})+(?:[.,]\d+)?|[-+~≈]?[$€£]?\d+(?:[.,]\d+)?`;
  const unit = String.raw`\s?(?:%|٪|MDH|DH|DHS|MAD|km²|km2|km|ha|MMDHS?|MDHS|Mds?|M€|€|M|K|x|×|م\.?د|درهم|هكتار|كلم²?|مليون|مليار|(?:millions?|billions?|trillions?|milliards?|bn)(?:\s(?:MAD|DHS?|USD|EUR|dirhams?|dollars?|euros?|m³|m3))?|[GMk]Wh?|TWh|m³|m3|tonnes?|dirhams?|USD|EUR)?`;
  let m = new RegExp(`^(${num})(${unit})(?=[\\s:]|$)\\s*[:–—-]?\\s*(.{3,})$`, "su").exec(s);
  let r = m && { value: `${m[1]}${m[2]}`.trim(), text: m[3] };
  if (!r) {
    m = new RegExp(`^(.{3,60}?)\\s*(?::|[–—-]\\s)\\s*(${num})(${unit})(?=\\s|$|\\.$)\\s*(.{0,40})$`, "su").exec(s);
    r = m && { value: `${m[2]}${m[3]}`.trim(), text: `${m[1]}${m[4] ? ` (${m[4].replace(/^\((.*)\)$/, "$1").replace(/\.$/, "").replace(/\s*\(([^()]*)\)?/g, ", $1").replace(/^, |[()]/g, "")})` : ""}`.replace(/ \(\)$/, "") };
  }
  if (!r) return null;
  // A year or a date is not a figure to show large.
  if (/^(19|20)\d\d$/.test(r.value)) return null;
  const p = /[%٪]/.test(r.value) ? Number(r.value.replace(/[^\d.,]/g, "").replace(",", ".")) : NaN;
  return { value: r.value, text: r.text.trim(), pct: Number.isFinite(p) && p >= 0 && p <= 100 ? p : null };
}

export function drawSlides(pres: any, o: { title: string; subtitle: string; slides: Slide[]; look: Look; rtl: boolean; label?: string; back?: { cover?: string; page?: string };
  /** One slide only: the first one, or a page with its number. */ only?: "cover" | "page"; at?: number; total?: number; /** Width of the page for a height of 7.5. */ width?: number; /** The photo of the cover. */ front?: Picture | null }) {
  W = o.width ?? 13.333;
  X1 = W - 0.55;
  const { look: L, rtl } = o;
  const thin = "Segoe UI Light", body = "Segoe UI";
  const right = rtl ? "right" : "left";
  const blueInk = L.style ? readable(L.blue) : onColor(L.blue);
  /** Everything is placed as for a page read from the left; an Arabic page is its mirror. */
  const mx = (x: number, w: number) => (rtl ? W - x - w : x);
  let s: any;
  const rect = (x: number, y: number, w: number, h: number, fill: string, more: object = {}) => s.addShape(pres.ShapeType.rect, { x: mx(x, w), y, w, h, fill: { color: fill }, line: { color: fill, width: 0 }, ...more });
  const line = (x1: number, y1: number, x2: number, y2: number, color = L.line, width = 0.75) => {
    const [a, b] = rtl ? [W - x1, W - x2] : [x1, x2];
    const flip = (b - a) * (y2 - y1) < 0;
    s.addShape(pres.ShapeType.line, { x: Math.min(a, b), y: Math.min(y1, y2), w: Math.abs(b - a), h: Math.abs(y2 - y1), line: { color, width }, ...(flip ? { flipV: true } : {}) });
  };
  type T = { size: number; face?: string; color?: string; light?: boolean; bold?: boolean; valign?: string; align?: string; spacing?: number; shrink?: boolean };
  const text = (t: any, x: number, y: number, w: number, h: number, p: T) => {
    const plain = Array.isArray(t) ? t.map((r: any) => r.text).join("") : String(t);
    const ar = AR.test(plain) || (rtl && !/[A-Za-z]/.test(plain));
    const align = p.align ?? right;
    s.addText(t, { x: mx(x, w), y, w, h, margin: 0, fontFace: p.face && !ar ? p.face : p.light ? thin : body, fontSize: p.size, bold: p.bold, color: p.color ?? L.ink, align, valign: p.valign ?? "top", rtlMode: ar, charSpacing: ar ? 0 : p.spacing ?? 0, fit: p.shrink === false ? "none" : "shrink", lineSpacingMultiple: ar ? 1 : 0.95 });
  };
  /** Width of a text in inches, near enough to choose its size. */
  const wide = (t: string, size: number) => ([...t].reduce((n, c) => n + (/[\u0600-\u06ff]/.test(c) ? 0.47 : /[A-ZÀ-Þ0-9%]/.test(c) ? 0.63 : /[ilj.,:;'|! ]/.test(c) ? 0.28 : /[mwMW]/.test(c) ? 0.86 : 0.55), 0) * size) / 72;
  const lines = (t: string, size: number, w: number) => t.split("\n").reduce((n, p) => {
    let [k, at] = [1, 0];
    for (const word of p.split(/\s+/)) {
      const q = wide(`${word} `, size);
      if (at && at + q > w) (k++, (at = q));
      else at += q;
    }
    return n + k;
  }, 0);
  /** The largest size, from `max` down, at which the text takes the room given. */
  const sized = (t: string, w: number, h: number, max: number, min = 10) => {
    max *= L.size ?? 1;
    if ((L.size ?? 1) < 1) min *= L.size!;
    for (let z = max; z > min; z -= z > 30 ? 2 : 1) if (lines(t, z, w * 0.97) * z * 1.34 / 72 <= h && t.split(/\s+/).every((x) => wide(x, z) <= w)) return z;
    return min;
  };
  const picture = (img: Picture, x: number, y: number, w: number, h: number, valign = 0.5) => {
    if (img.photo) {
      const k = Math.max(w / img.w, h / img.h), [iw, ih] = [img.w * k, img.h * k];
      return void s.addImage({ data: img.data, x: mx(x, w), y, w: iw, h: ih, sizing: { type: "crop", x: (iw - w) / 2, y: (ih - h) / 2, w, h } });
    }
    const k = Math.min(w / img.w, h / img.h);
    s.addImage({ data: img.data, x: mx(x, w) + (w - img.w * k) / 2, y: y + (h - img.h * k) * valign, w: img.w * k, h: img.h * k });
  };
  const dot = (x: number, y: number, d: number) => s.addShape(pres.ShapeType.ellipse, { x: mx(x, d), y: y - d / 2, w: d, h: d, fill: { color: L.blue }, line: { type: "none" } });
  const list = (items: string[], x: number, y: number, w: number, h: number, max = 18) => {
    const n = items.length;
    let z = max;
    const room = (q: number) => items.reduce((a, b) => a + lines(bare(b), q, w - 0.42) * q * 1.34 / 72 + 0.22, 0);
    while (z > 9 && room(z) > h) z -= 0.5;
    const spare = Math.min(0.3, Math.max(0, (h - room(z)) / n));
    let at = y;
    items.forEach((b, i) => {
      const t = bare(b), hh = lines(t, z, w - 0.42) * z * 1.34 / 72 + 0.22 + spare;
      if (/^\*\*[^*]+\*\*:?$/.test(b.trim())) text(t, x, at, w, hh, { size: z, bold: true, valign: "middle" });
      else {
        dot(x, at + hh / 2, 0.085);
        const p = parted(b);
        text(p ? [{ text: `${p.head}: `, options: { bold: true } }, { text: p.body }] : t, x + 0.32, at, w - 0.32, hh, { size: z, valign: "middle" });
      }
      at += hh;
      if (i < n - 1) line(x, at, x + w, at, L.line, 0.5);
    });
  };
  const shade = (hex: string, k: number) => [0, 2, 4].map((i) => Math.round(Math.min(255, Math.max(0, parseInt(hex.slice(i, i + 2), 16) * (1 + k)))).toString(16).padStart(2, "0")).join("").toUpperCase();
  let tableH = 0;
  /** An open table: its names in the colour over a strong line, thin lines between the rows. */
  const table = (t: NonNullable<Slide["table"]>, x: number, y: number, w: number, h: number) => {
    const cell = (v: unknown) => (v === null || v === undefined ? "" : String(v));
    const isNum = t.columns.map((_, c) => t.rows.length > 0 && t.rows.every((r) => /^\s*(?:[+\-~≈]?\s?[\d\s\u00a0\u202f.,]*\d\s?(?:%|٪|[A-Za-z²³€$]{1,5})?|[–—-]?)\s*$/.test(cell(r[c]))) && t.rows.some((r) => /\d/.test(cell(r[c]))));
    const need = t.columns.map((c, i) => Math.min(38, Math.max(4, c.length, ...t.rows.map((r) => cell(r[i]).length))));
    const sum = need.reduce((a, b) => a + b, 0);
    // A column is at least as wide as its longest word: no word is cut in two.
    const word = t.columns.map((c, i) => Math.max(...[[c, 1.08], ...t.rows.map((r) => [cell(r[i]), 1])].flatMap(([v, k]) => String(v).split(/[\s\-–/]+/).map((x) => x.length * Number(k)))));
    const least = (q: number) => word.map((n) => (n * q * 0.6) / 72 + 0.24);
    const share = (q: number) => {
      const min = least(q), all = need.map((n) => (n / sum) * w), short = all.map((v, i) => Math.max(0, min[i] - v)), spare = all.map((v, i) => Math.max(0, v - min[i]));
      const miss = short.reduce((a, b) => a + b, 0), free = spare.reduce((a, b) => a + b, 0);
      return !miss || miss > free ? all : all.map((v, i) => v + short[i] - (spare[i] / free) * miss);
    };
    let colW = need.map((q) => (q / sum) * w);
    const rows = t.rows.length + 1;
    let z = rows <= 6 ? 20 : rows <= 8 ? 18 : 15;
    const tall = (q: number) => [t.columns, ...t.rows].reduce((a, r) => a + Math.max(...t.columns.map((_, i) => lines(cell((r as unknown[])[i]), q, colW[i] - 0.22))) * q * 1.3 / 72 + 0.14, 0);
    const fits = (q: number) => ((colW = share(q)), tall(q) <= h);
    while (z > 7 && (!fits(z) || (z > 10 && least(z).reduce((a, b) => a + b, 0) > w))) z -= 0.5;
    colW = share(z);
    const rh = Math.min(rows <= 6 ? 0.8 : 0.62, Math.max(0.2, h / rows));
    tableH = Math.max(rh * rows, tall(z));
    const none = { type: "none" }, rule = { type: "solid", pt: 0.75, color: L.line }, strong = { type: "solid", pt: 2, color: L.blue };
    const make = (r: unknown[], head: boolean, i: number) => {
      const total = /^(total|المجموع|مجموع|ensemble)/i.test(cell(r[0]).trim());
      return t.columns.map((_, c) => ({ text: cell(r[c]), options: {
        bold: head || total || c === 0, color: head ? leaf : L.ink, ...(total ? { fill: { color: mintOf(0.14) } } : {}),
        align: isNum[c] ? (rtl ? "left" : "right") : right, valign: "middle", rtlMode: AR.test(cell(r[c])) || rtl, border: [none, none, head ? strong : rule, none], margin: [0.03, 0.08, 0.03, 0.08], fontFace: body,
      } }));
    };
    const order = <X,>(r: X[]) => (rtl ? [...r].reverse() : r);
    s.addTable([order(make(t.columns, true, 0)), ...t.rows.map((r, i) => order(make(r as unknown[], false, i)))], { x: mx(x, w), y, w, colW: order(colW), rowH: rh, fontSize: z, autoPage: false });
  };
  const chart = (c: NonNullable<Slide["chart"]>, x: number, y: number, w: number, h: number) => {
    const data = c.data.slice(0, 25);
    const line = /line|area|courbe/i.test(c.type), pie = /pie|donut|doughnut|ring/i.test(c.type) && data.length <= 6;
    // Long names are read on horizontal bars.
    const across = !line && !pie && (data.length > 7 || data.some((q) => q.label.length > 12));
    const shown = across ? [...data].reverse() : data;
    const top = Math.max(...data.map((q) => q.value));
    const type = line ? pres.charts.LINE : pie ? pres.charts.DOUGHNUT : pres.charts.BAR;
    const ramp = L.style ? [...L.style.ramp, ...["DD8A2E", "7D5FBD", "93992A", "4472BD"]] : [L.blue, "DD8A2E", "7D5FBD", "93992A", "BF4F74", "4472BD"];
    s.addChart(type, [{ name: " ", labels: shown.map((q) => q.label), values: shown.map((q) => q.value) }], {
      x: mx(x, w), y, w, h, showLegend: pie, legendPos: "b", legendFontSize: 13, legendColor: L.ink, legendFontFace: body,
      chartColors: pie ? ramp.slice(0, data.length) : line ? [L.blue] : shown.map((q) => (q.value === top ? L.blue : mintOf(0.42))),
      barDir: across ? "bar" : "col", barGapWidthPct: across ? 45 : 65, lineSize: 3, lineDataSymbolSize: 8,
      showValue: !line || data.length <= 12, dataLabelColor: pie ? "FFFFFF" : L.ink, dataLabelFontSize: across && data.length > 14 ? 10 : 15, dataLabelFontBold: true, dataLabelFontFace: body,
      dataLabelFormatCode: data.every((q) => Number.isInteger(q.value)) ? "#,##0" : "#,##0.0#", dataLabelPosition: line ? "t" : pie ? "ctr" : "outEnd",
      holeSize: 58, dataBorder: { pt: 2, color: L.page }, showTitle: false,
      catAxisLabelColor: L.ink, catAxisLabelFontSize: across && data.length > 14 ? 10 : 14, catAxisLabelFontFace: body, catAxisLineShow: !across, catGridLine: { style: "none" },
      valAxisHidden: true, valAxisLineShow: false, valGridLine: { style: "none" }, valAxisMinVal: Math.min(0, ...data.map((q) => q.value)),
      ...(rtl && !across && !pie ? { catAxisOrientation: "maxMin" } : {}),
    });
  };

  // ---- the pages: one system for every design. Open pages, thin rules, one colour used little, large figures, the words close to what they explain.
  const st = L.style, face = st?.font;
  const mintOf = (k: number) => blend(st ? L.card : L.dark ? blend(L.page, "FFFFFF", 0.05) : "FFFFFF", L.blue, Math.min(1, L.dark ? k * 1.4 : k)).toUpperCase();
  // The deep tone of the colour is for words: it must be read on the page.
  const leaf = L.dark ? blend(L.blue, "FFFFFF", bright(L.blue) > 0.6 ? 0 : 0.4).toUpperCase() : shade(L.blue, bright(L.blue) > 0.6 ? -0.45 : -0.14);
  const quiet = blend(L.ink, L.page, 0.22).toUpperCase();
  const bottom = H - 0.75;
  const high = (t: string, z: number, w: number) => (t ? (lines(t, z * 1.03, w * 0.98) * z * 1.32) / 72 : 0);
  /** A short stroke of the colour: where to start to read. */
  const stroke = (x: number, y: number, w = 0.6, color = L.blue, h = 0.055) => rect(x, y, w, h, color);
  const box = (x: number, y: number, w: number, h: number, fill = L.card) => {
    const r = st ? st.round / 100 : 0.08;
    s.addShape(r ? pres.ShapeType.roundRect : pres.ShapeType.rect, { x: mx(x, w), y, w, h, ...(r ? { rectRadius: Math.min(r, h / 4) } : {}), fill: { color: fill }, line: { color: st?.edge ?? L.line, width: 0.75 } });
  };
  /** The ground of the first page: the colour of the design, or the dark of a dark one. */
  const deep = L.dark ? L.page : L.blue, coverInk = st || L.dark ? L.ink : onColor(L.blue), coverAccent = st ? L.blue : L.dark ? L.blue : coverInk;
  const beside = st && /^(ember|sun|shapes|rule|stripes|pulse|orbs|blocks|bubbles)$/.test(st.art) ? W * 0.3 : W * 0.12;
  const coverPage = () => {
    s = pres.addSlide();
    s.background = o.back?.cover ? { data: o.back.cover } : { color: deep };
    const img = o.front ?? (o.slides[0]?.img && o.only === "cover" ? o.slides[0].img : null), iw = W * 0.4;
    if (img) {
      // The picture fills the side of the page, cut to its shape.
      const k = Math.max(iw / img.w, H / img.h), [w, h] = [img.w * k, img.h * k];
      s.addImage({ data: img.data, x: mx(W - iw, iw), y: 0, w, h, sizing: { type: "crop", x: (w - iw) / 2, y: (h - H) / 2, w: iw, h: H } });
    }
    const x = 0.85, w = W - x - (img ? iw + 0.5 : Math.max(0.85, beside)), t = o.title.replace(/\*\*/g, "").trim();
    const size = sized(t, w, 2.7, 56, 26), th = high(t, size, w), zs = o.subtitle ? sized(o.subtitle, w, 1.2, 22, 12) : 0, sh = high(o.subtitle, zs, w);
    // Figures are on the first page only when they were put there.
    const figs = o.only === "cover" ? (o.slides[0]?.bullets ?? []).map(figureOf).filter((q) => q && q.text.length <= 48 && q.value.length <= 14).slice(0, 3) as Array<{ value: string; text: string }> : [];
    const y = Math.max(1.0, (H - th - (sh ? sh + 0.65 : 0.3)) * (figs.length ? 0.32 : 0.46));
    if (o.label) text(o.label, x, y - 0.55, w, 0.36, { size: 14, bold: true, color: coverAccent, valign: "bottom" });
    text(t, x, y, w, th + 0.1, { size, bold: !st || rtl, face, color: L.title ?? coverInk });
    stroke(x, y + th + 0.22, 0.9, coverAccent, 0.06);
    if (o.subtitle) text(o.subtitle, x, y + th + 0.5, w, sh + 0.1, { size: zs, color: coverInk });
    const fw = w / 3;
    figs.forEach((q, i) => {
      text(q.value, x + i * fw, 5.6, fw - 0.3, 0.6, { size: sized(q.value, fw - 0.3, 0.6, 28, 14), bold: true, color: coverAccent, valign: "middle" });
      text(q.text, x + i * fw, 6.22, fw - 0.3, 0.6, { size: 13, color: coverInk });
    });
  };
  const number = (n: number, color: string) => {
    if (!L.plain) s.addText(String(n), { x: mx(X1 - 0.8, 0.8), y: H - 0.5, w: 0.8, h: 0.26, margin: 0, fontFace: body, fontSize: 10, color, align: rtl ? "left" : "right", valign: "middle", rtlMode: false });
  };
  /** The title, and where the content starts. */
  const head = (d: Slide, n: number) => {
    s = pres.addSlide();
    s.background = o.back?.page ? { data: o.back.page } : { color: L.page };
    number(n, L.soft);
    const k = d.label || o.label || "", y = k ? 0.78 : 0.52;
    if (k) text(k, X0, 0.44, 9, 0.28, { size: 12, bold: true, color: leaf, valign: "middle" });
    const size = sized(d.title, X1 - X0, 1.15, 32, 18), th = high(d.title, size, X1 - X0);
    text(d.title, X0, y, X1 - X0, Math.max(0.6, th + 0.05), { size, bold: !st || rtl, face, color: L.title });
    let at = y + Math.max(0.5, th) + 0.06;
    if (d.subtitle) {
      const z = sized(d.subtitle, X1 - X0, 0.62, 16, 11), h = high(d.subtitle, z, X1 - X0);
      text(d.subtitle, X0, at, X1 - X0, h + 0.05, { size: z, color: L.soft });
      at += h + 0.05;
    }
    return Math.max(1.6, at + 0.3);
  };
  /** Content shorter than the page: a little under the title, never glued to it. */
  const lower = (y: number, h: number, k = 0.3) => y + Math.max(0, Math.min(1, (bottom - y - h) * k));
  const figures = (f: Array<NonNullable<ReturnType<typeof figureOf>>>, y: number) => {
    const n = f.length, gap = 0.55, w = (X1 - X0 - gap * (n - 1)) / n;
    const z = Math.min(...f.map((q) => sized(q.value, w - 0.1, 1.5, [115, 88, 64, 50][n - 1] ?? 44, 20))), vh = (z * 1.3) / 72;
    const zt = Math.min(...f.map((q) => sized(q.text, w - 0.1, 1.5, n < 3 ? 26 : 21, 12))), wh = Math.max(...f.map((q) => high(q.text, zt, w - 0.1))), bar = f.some((q) => q.pct !== null);
    const top = lower(y, vh + wh + (bar ? 1 : 0.6), 0.38);
    f.forEach((q, i) => {
      const x = X0 + i * (w + gap), at = top + 0.3;
      line(x, top, x + w, top, L.line, 1);
      stroke(x, top - 0.02, 0.7);
      text(q.value, x, at, w, vh, { size: z, bold: true, color: leaf, valign: "middle" });
      text(q.text, x, at + vh + 0.1, w - 0.1, wh + 0.1, { size: zt });
      if (q.pct !== null) {
        const by = at + vh + wh + 0.42;
        rect(x, by, w, 0.09, mintOf(0.2));
        if (q.pct > 0) rect(x, by, (w * q.pct) / 100, 0.09, L.blue);
      }
    });
  };
  /** Two to six points: cards of the same kind, as high as their words. */
  const cards = (d: Slide, y: number) => {
    const n = d.bullets.length, cols = n <= 3 ? n : n === 4 ? 2 : 3, rows = Math.ceil(n / cols), gap = 0.3, pad = 0.36;
    const parts = d.bullets.map((b) => parted(b) ?? { head: "", body: bare(b) });
    const most = (bottom - y - gap * (rows - 1)) / rows, widthOf = (r: number) => { const k = Math.min(cols, n - r * cols); return (X1 - X0 - gap * (k - 1)) / k; };
    const iw = widthOf(0) - 2 * pad;
    const zh = Math.min(...parts.map((p) => (p.head ? sized(p.head, iw, 0.95, rows > 1 && cols > 2 ? 21 : 24, 12) : 24))), hh = Math.max(...parts.map((p) => high(p.head, zh, iw))), top = hh ? hh + 0.1 : 0;
    const zb = Math.min(...parts.map((p) => sized(p.body, iw, most - 2 * pad - top, hh ? (rows > 1 ? 18 : 20) : 22, 9))), bh = Math.max(...parts.map((p) => high(p.body, zb, iw)));
    const h = Math.min(most, Math.max(rows > 1 ? 1.9 : 2.6, bh + top + 2 * pad + 0.2)), at0 = lower(y, h * rows + gap * (rows - 1), 0.25);
    parts.forEach((p, i) => {
      const r = Math.floor(i / cols), w = widthOf(r), x = X0 + (i % cols) * (w + gap), at = at0 + r * (h + gap);
      box(x, at, w, h);
      if (p.head) text(p.head, x + pad, at + pad, w - 2 * pad, hh, { size: zh, bold: true });
      text(p.body, x + pad, at + pad + (p.head ? top : 0), w - 2 * pad, h - 2 * pad - (p.head ? top : 0), { size: zb, color: p.head ? quiet : L.ink });
    });
  };
  /** The steps on one line, their number in the colour. */
  const steps = (d: Slide, y: number) => {
    const n = d.bullets.length, gap = 0.35, w = (X1 - X0 - gap * (n - 1)) / n, r = 0.62;
    const parts = d.bullets.map((b) => parted(b) ?? { head: "", body: bare(b) });
    const zh = Math.min(...parts.map((p) => (p.head ? sized(p.head, w - 0.1, 0.95, 24, 12) : 24))), hh = Math.max(...parts.map((p) => high(p.head, zh, w - 0.1)));
    const zb = Math.min(...parts.map((p) => sized(p.body, w - 0.1, bottom - y - r - hh - 0.7, n < 4 ? 21 : 19, 9))), bh = Math.max(...parts.map((p) => high(p.body, zb, w - 0.1)));
    const at = lower(y, r + 0.35 + hh + bh + 0.1, 0.36);
    line(X0 + r, at + r / 2, X0 + (n - 1) * (w + gap), at + r / 2, L.line, 1.5);
    parts.forEach((p, i) => {
      const x = X0 + i * (w + gap), t = at + r + 0.32;
      s.addText(String(i + 1), { shape: pres.ShapeType.ellipse, x: mx(x, r), y: at, w: r, h: r, margin: 0, align: "center", valign: "middle", fontSize: 20, bold: true, fontFace: body, color: blueInk, fill: { color: L.blue }, line: { color: L.page, width: 3 }, rtlMode: false });
      if (p.head) text(p.head, x, t, w - 0.1, hh, { size: zh, bold: true });
      text(p.body, x, t + (hh ? hh + 0.08 : 0), w - 0.1, bottom - t - hh, { size: zb, color: p.head ? quiet : L.ink });
    });
  };
  /** Two or three things face to face. Under them, what to conclude. */
  const versus = (d: Slide, y: number) => {
    const all = d.compare!.slice(0, 3), n = all.length, gap = 0.35, w = (X1 - X0 - gap * (n - 1)) / n, end = d.bullets.map(bare).filter(Boolean).map((b, i, all) => (i < all.length - 1 && !/[.!?؟:;…]$/.test(b) ? `${b}.` : b)).join(" "), room = bottom - y - (end ? 0.85 : 0), iw = w - 1.05;
    const zt = Math.min(...all.map((c) => sized(c.title, w - 0.8, 0.6, 24, 12))), pts = all.map((c) => c.points.map(bare));
    const tall = (c: string[], z: number) => c.reduce((k, p) => k + high(p, z, iw), 0);
    const zb = Math.min(...pts.map((c) => { for (let z = 21; z > 9; z--) if (tall(c, z) + 0.16 * c.length <= room - 1.45) return z; return 9; }));
    const apart = Math.min(0.26, Math.max(0.1, Math.min(...pts.map((c) => (room - 1.45 - tall(c, zb)) / Math.max(1, c.length)))));
    const h = Math.min(room, Math.max(2.6, Math.max(...pts.map((c) => tall(c, zb) + apart * c.length)) + 1.45)), top = lower(y, h + (end ? 0.85 : 0), 0.2);
    all.forEach((c, i) => {
      const x = X0 + i * (w + gap);
      box(x, top, w, h);
      text(c.title, x + 0.4, top + 0.28, w - 0.8, 0.6, { size: zt, bold: true, color: leaf, valign: "middle" });
      line(x + 0.4, top + 1.0, x + w - 0.4, top + 1.0, L.line, 1);
      stroke(x + 0.4, top + 0.98, 0.6);
      let at = top + 1.24;
      for (const p of pts[i]) {
        const ph = high(p, zb, iw);
        dot(x + 0.42, at + (zb * 1.25) / 144, 0.085);
        text(p, x + 0.68, at, iw, ph + 0.05, { size: zb });
        at += ph + apart;
      }
    });
    if (end) text(end, X0, top + h + 0.2, X1 - X0, 0.65, { size: sized(end, X1 - X0, 0.62, 20, 11), bold: true, valign: "middle" });
  };
  /** The words of someone, alone on the page. */
  const quoted = (d: Slide, y: number) => {
    const said = d.bullets.map(bare).filter((b) => !/^[—–-]/.test(b)).join("\n").replace(/^["«“]\s*|\s*["»”]$/g, ""), who = (d.bullets.map(bare).find((b) => /^[—–-]/.test(b)) ?? "").replace(/^[—–-]\s*/, ""), w = X1 - X0 - 2;
    const z = sized(said, w, bottom - y - 1.9, 38, 15), h = high(said, z, w), top = lower(y, h + 1.8, 0.34);
    s.addText(rtl ? "”" : "“", { x: mx(X0 - 0.03, 1.5), y: top - 0.1, w: 1.5, h: 1, margin: 0, fontFace: "Georgia", fontSize: 96, bold: true, color: L.blue, align: right, valign: "top" });
    text(said, X0, top + 0.95, w, h + 0.1, { size: z, face: "Georgia" });
    if (who) (stroke(X0, top + h + 1.38), text(who, X0, top + h + 1.52, w, 0.4, { size: 17, color: L.soft }));
  };
  /** One sentence to remember. */
  const statement = (d: Slide, y: number) => {
    const long = d.bullets.map(bare).join("\n"), w = X1 - X0 - 1.6, z = sized(long, w, bottom - y - 0.8, 42, 14), h = high(long, z, w), top = lower(y, h + 0.4, 0.36);
    stroke(X0, top, 0.9, L.blue, 0.07);
    text(long, X0, top + 0.35, w, h + 0.1, { size: z, bold: !st || rtl, face });
  };
  /** A page between two parts, in the ground of the cover. */
  const divider = (d: Slide, i: number) => {
    s = pres.addSlide();
    s.background = o.back?.cover ? { data: o.back.cover } : { color: deep };
    const x = 0.85, w = W - x - Math.max(0.85, beside), more = [d.subtitle, ...d.bullets.map(bare)].filter(Boolean).join("\n"), z = sized(d.title, w, 2, 46, 24), th = high(d.title, z, w), zm = more ? sized(more, w, 1.8, 20, 12) : 0, mh = high(more, zm, w), y = Math.max(0.9, (H - th - mh - 0.6) * 0.46);
    if (d.label) text(d.label, x, y - 0.5, w, 0.34, { size: 14, bold: true, color: coverAccent, valign: "bottom" });
    text(d.title, x, y, w, th + 0.1, { size: z, bold: !st || rtl, face, color: coverInk });
    stroke(x, y + th + 0.2, 0.9, coverAccent, 0.06);
    if (more) text(more, x, y + th + 0.46, w, mh + 0.1, { size: zm, color: coverInk });
    number(i + 1, coverInk);
  };
  /** A photo on the whole page, the words on a band at its foot. */
  const photo = (d: Slide, i: number) => {
    s = pres.addSlide();
    s.background = { color: L.page };
    const g = d.img!, k = Math.max(W / g.w, H / g.h), [w, h] = [g.w * k, g.h * k], more = [d.subtitle, ...d.bullets.map(bare)].filter(Boolean).join(" · "), bh = more ? 2.0 : 1.4;
    s.addImage({ data: g.data, x: 0, y: 0, w, h, sizing: { type: "crop", x: (w - W) / 2, y: (h - H) / 2, w: W, h: H } });
    s.addShape(pres.ShapeType.rect, { x: 0, y: H - bh, w: W, h: bh, fill: { color: "0B0B0B", transparency: 28 }, line: { type: "none" } });
    text(d.title, X0, H - bh + 0.2, X1 - X0, 0.95, { size: sized(d.title, X1 - X0, 0.9, 34, 16), bold: !st || rtl, face, color: "FFFFFF", valign: "middle" });
    if (more) text(more, X0, H - 0.8, X1 - X0 - 1, 0.55, { size: sized(more, X1 - X0 - 1, 0.5, 16, 10), color: "E8E8E8" });
    number(i + 1, "FFFFFF");
  };
  /** Words beside a chart, a table or a picture: the key word on its line, what it says under it. */
  const aside = (items: string[], x: number, y: number, w: number, h: number) => {
    const parts = items.map((b) => parted(b) ?? { head: "", body: bare(b) }), gap = 0.42;
    const tall = (z: number) => parts.reduce((a, p) => a + high(p.head, z + 2, w) + high(p.body, z, w), 0) + gap * (parts.length - 1);
    let z = 19;
    while (z > 9 && tall(z) > h) z -= 0.5;
    let at = y + Math.max(0, h - tall(z)) * 0.32;
    parts.forEach((p, i) => {
      const hh = high(p.head, z + 2, w), bh = high(p.body, z, w);
      if (i) line(x, at - gap / 2, x + w, at - gap / 2, L.line, 0.75);
      if (p.head) text(p.head, x, at, w, hh, { size: z + 2, bold: true, color: leaf });
      text(p.body, x, at + hh, w, bh + 0.04, { size: z });
      at += hh + bh + gap;
    });
  };
  const slide = (d: Slide, i: number) => {
    const asked = String(d.layout ?? "").toLowerCase(), alone = !d.table && !d.chart && !d.img;
    if (/^(section|divider|chapter)/.test(asked) && alone) return divider(d, i);
    if (/^(photo|full)/.test(asked) && d.img && !L.plain) return photo(d, i);
    const n = d.bullets.length, y = head(d, i + 1);
    if (d.compare && d.compare.length > 1) return versus(d, y);
    if (/^quote/.test(asked) && n && alone) return quoted(d, y);
    // A drawing or a capture alone: all the room of the page.
    if (/^picture/.test(asked) && d.img && !n && !d.table && !d.chart) return picture(d.img, X0, y - 0.1, X1 - X0, H - 0.55 - (y - 0.1));
    const f = d.bullets.map(figureOf);
    const parts = [d.chart && ((x: number, w: number, at: number, h: number) => chart(d.chart!, x, at, w, h)), d.table && ((x: number, w: number, at: number, h: number) => table(d.table!, x, at, w, h)), d.img && ((x: number, w: number, at: number, h: number) => picture(d.img!, x, at, w, h))].filter(Boolean) as Array<(x: number, w: number, at: number, h: number) => void>;
    if (!parts.length) {
      if (!n) return;
      if (n <= 4 && f.every(Boolean) && !/list|bullets|statement/.test(asked)) return figures(f as any, y);
      if (n === 1 || /statement|quote|section/.test(asked)) return statement(d, y);
      if (n <= 5 && (/steps?|process|timeline|zigzag/.test(asked) || /(?<!\p{L})(steps?|[ée]tapes?|process\w*|procedure|proc[ée]dure|timeline|phases?|roadmap|calendrier)(?!\p{L})|مراحل|خطوات|مسطرة|مسار/iu.test(d.title)) && !/list/.test(asked)) return steps(d, y);
      if (n <= 6 && !/list|bullets/.test(asked)) return cards(d, y);
      return list(d.bullets, X0, y, X1 - X0, bottom - y, 20);
    }
    // One line of words with a chart or a table: the message, under it. More: beside it.
    const under = n === 1 ? 0.8 : 0, side = n > 1 ? 3.9 : 0, gap = 0.55, h = bottom - y - under, x0 = X0 + (side ? side + gap : 0), w = (X1 - x0 - gap * (parts.length - 1)) / parts.length;
    if (side) aside(d.bullets, X0, y, side, h);
    parts.forEach((draw, k) => draw(x0 + k * (w + gap), w, y, h));
    if (under) {
      const t = bare(d.bullets[0]), at = d.table && parts.length === 1 ? Math.min(bottom - 0.6, y + tableH + 0.3) : bottom - 0.6;
      text(t, X0, at, X1 - X0, 0.6, { size: sized(t, X1 - X0, 0.58, 20, 11), bold: true, valign: "middle" });
    }
  };
  const first = (o.at ?? 1) - 1;
  if (o.only === "cover") return coverPage();
  if (!o.only) coverPage();
  o.slides.forEach((d, i) => {
    slide(d, first + i);
    if (d.source) text(d.source, X0, H - 0.5, X1 - X0 - 1, 0.26, { size: 9, color: L.soft, valign: "middle" });
    if (d.notes) s.addNotes(d.notes);
  });
}
