/**
 * Arabic words that look wrong in a table that was read or typed, each with what it could be. Nothing is changed here: the user decides.
 * The words, their number of uses and the way to look for near words are those of ar-corrector (Bassel Kassem, MIT). Added for scans:
 * the letters a reader takes for one another, two words written as one, spaces in the wrong places, the other words of the same table,
 * and the names of Morocco (ma.txt: its places from GeoNames, CC BY 4.0; the names of persons written for Nabih).
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { DATA_DIR } from "./config.ts";

/** why: the whole cell does not fit its column (columns.ts), said in English and in Arabic; to may then be empty. */
export interface Suspect { word: string; to: string[]; cells: Array<[number, number]>; why?: [string, string] }

let words: Map<string, number> | null = null;
function known(): Map<string, number> {
  if (words) return words;
  words = new Map();
  const add = (text: string) => { for (const l of text.split("\n")) { const [n, ...w] = l.split(" "); for (const x of w) if (Number(n) > (words!.get(x) ?? 0)) words!.set(x, Number(n)); } };
  add(zlib.gunzipSync(fs.readFileSync(path.join(DATA_DIR, "spelling", "ar.txt.gz"))).toString("utf-8"));
  // The names of places, families and persons of Morocco, and the words of its offices.
  try { add(fs.readFileSync(path.join(DATA_DIR, "spelling", "ma.txt"), "utf-8")); } catch { /* the general list alone */ }
  return words;
}
const ABC = [..."ابتثجحخدذرزسشصضطظعغفقكلمنهويءآأؤإئةى"];
/** Letters that differ by their dots, or that are drawn nearly alike. */
const ALIKE = ["بتثنيئ", "جحخ", "دذ", "رز", "سش", "صض", "طظ", "عغ", "فق", "ةه", "ىيئ", "اأإآ", "وؤ", "كل", "زو", "رو", "حعم"];
const near = (a: string, b: string) => ALIKE.some((g) => g.includes(a) && g.includes(b));
const plain = (w: string) => w.replace(/[\u064b-\u0652\u0670\u0640]/g, "");
/** People write these one for the other: that is not a mistake to report. */
const loose = (w: string) => w.replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة$/, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي");
let loosely: Map<string, number> | null = null;
function used(w: string): number {
  const k = known();
  if (!loosely) {
    loosely = new Map();
    for (const [x, n] of k) { const l = loose(x); loosely.set(l, (loosely.get(l) ?? 0) + n); }
  }
  const n = (x: string) => loosely!.get(loose(x)) ?? 0;
  let best = n(w);
  // "وبالجماعة": what is written before the word counts for less.
  for (const p of ["و", "ف", "ب", "ك", "ل", "ال", "وال", "بال", "فال", "كال", "لل", "ولل"]) if (w.startsWith(p) && w.length - p.length >= 3) best = Math.max(best, Math.floor(n(w.slice(p.length)) / 20));
  // "الترتيبي", "جماعاتية": a known word with an ending.
  for (const p of ["ي", "ية", "ات", "ون", "ين", "ها", "هم", "نا"]) if (w.endsWith(p) && w.length - p.length >= 4) best = Math.max(best, Math.floor(n(w.slice(0, -p.length)) / 20));
  return best;
}
const WORD = /[\u0621-\u063a\u0640-\u0652\u0670]+/g;
export const NAMES = /(ال)?[اإأ]?سم|النسب|اللقب|\b(nom|pr[ée]nom|name|surname)\b/i;

/** The near words of ar-corrector (one letter more, less, other, or two that changed places) that exist, the most likely first. */
function nearWords(w: string, here: Map<string, number>, before = "", after = "", pairs?: Set<string>): Array<{ to: string; score: number }> {
  const k = known(), out = new Map<string, number>(), bare = (x: string) => x.replace(/^ال/, "");
  const met = (a: string, b: string) => !!a && !!b && !!pairs && (pairs.has(`${a} ${b}`) || pairs.has(`${a} ${bare(b)}`));
  const add = (x: string, bonus: number) => {
    if (x === w || x.length < 2 || loose(x) === loose(w)) return;
    const n = k.get(x) ?? 0, h = here.get(x) ?? 0;
    // A word of this same table is a better witness than any list.
    if (n < 5 && h < 2) return;
    const s = Math.log10(n + 1) + bonus + (h ? 1.5 + Math.min(1.5, Math.log2(h + 1) / 2) : 0) + (met(before, x) || met(x, after) ? 2.5 : 0);
    if (s > (out.get(x) ?? -9)) out.set(x, s);
  };
  for (let i = 0; i <= w.length; i++) {
    const a = w.slice(0, i), b = w.slice(i);
    if (b) add(a + b.slice(1), -0.3);
    if (b.length > 1) add(a + b[1] + b[0] + b.slice(2), 0.2);
    for (const c of ABC) {
      if (b) add(a + c + b.slice(1), near(c, b[0]) ? 1.6 : 0);
      add(a + c + b, 0);
    }
  }
  const list = [...out].map(([to, score]) => ({ to, score }));
  // Two words that lost their space: both must be common, or of this table.
  for (let i = 2; i <= w.length - 2 && w.length >= 7; i++) {
    const a = w.slice(0, i), b = w.slice(i), good = (x: string) => (here.get(x) ?? 0) * 60 + (k.get(x) ?? 0);
    if (a.length < 3 && !/^(بن|ام|أم|من|في|لا)$/.test(a)) continue;
    const x = good(a), y = good(b);
    // Two words written as one: the name after a common word may be in no list.
    if (x >= 100 && !y && a.startsWith("ال") && a.length >= 5 && b.length >= 5) { list.push({ to: `${a} ${b}`, score: Math.log10(x + 1) + a.length * 0.12 }); continue; }
    if (Math.max(x, y) < 100 || Math.min(x, y) < 1 || b.length < 3) continue;
    list.push({ to: `${a} ${b}`, score: Math.log10(x + 1) + Math.log10(y + 1) * 0.8 + (a.length + b.length) * 0.12 - 1 });
  }
  return list.sort((p, q) => q.score - p.score);
}

const TOTAL = 9;
/** What was already looked up for this table: the same pieces come back all the time. */
interface Known { here: Map<string, number>; odds: Map<string, number>; longer: Map<string, { to: string; cost: number } | null>; runs: Map<string, Array<{ raw: string; to: string }>>; until: number }
/** How unlikely a word is, by its uses: 1 for the most common ones. Infinity: not a word that is known. */
function odds(x: string, k: Known): number {
  let o = k.odds.get(x);
  if (o === undefined) k.odds.set(x, (o = rare(x, k.here)));
  return o;
}
/** The word that lost one letter: "تصحي" is "تصحيح". */
function longer(x: string, k: Known) {
  let o = k.longer.get(x);
  if (o === undefined) {
    let to = "", most = 999;
    for (let i = 2; i <= x.length; i++) for (const c of ABC) {
      const w = x.slice(0, i) + c + x.slice(i), h = k.here.get(w) ?? 0, n = known().get(w) ?? 0;
      // A real word that this table already has is the best witness.
      const u = n + (h && n > 20 ? 1000 * h : h > 1 ? 500 * h : 0);
      if (u > most) (most = u), (to = w);
    }
    k.longer.set(x, (o = to ? { to, cost: 9 + TOTAL - Math.log10(most) } : null));
  }
  return o;
}
function rare(x: string, here: Map<string, number>): number {
  if (x.length < 2) return x === "و" ? 5 : Infinity;
  const n = known().get(x) ?? 0, h = x.length >= 4 ? here.get(x) ?? 0 : 0, u = Math.max(n, x.length >= 4 ? used(x) : 0, h >= 3 ? h * 200 : 0);
  return u < (x.length < 4 ? 2000 : x.startsWith("ال") && x.length >= 6 ? 3 : 40) || /^[ةىء]|^.{4,}[أإ]$/.test(x) ? Infinity : TOTAL - Math.log10(u);
}
/** "عب دالواح دتصحي": the letters are right, the spaces are not. The same letters in words that exist, null when they do not all fit. */
function respace(parts: string[], k: Known, lost: boolean): string[] | null {
  const s = parts.join(""), best: Array<{ cost: number; from: number; to: string } | null> = [{ cost: 0, from: 0, to: "" }];
  if (s.length > 70) return null;
  for (let z = 1; z <= s.length; z++) {
    best[z] = null;
    for (let a = Math.max(0, z - 16); a < z; a++) {
      if (!best[a]) continue;
      const x = s.slice(a, z);
      let c = odds(x, k), to = x;
      // One letter was lost too: only for a long enough word.
      if (lost && c === Infinity && x.length >= 4) {
        const n = longer(x, k);
        if (n) (c = n.cost), (to = n.to);
      }
      if (c < Infinity && (!best[z] || best[a]!.cost + c < best[z]!.cost)) best[z] = { cost: best[a]!.cost + c, from: a, to };
    }
  }
  if (!best[s.length]) return null;
  const out: string[] = [];
  let other = 0;
  for (let z = s.length; z > 0; z = best[z]!.from) out.unshift(best[z]!.to), (other += Number(best[z]!.to !== s.slice(best[z]!.from, z)));
  // A word that was already right stays whole.
  if (other > 1 || parts.some((p) => p.length >= 4 && used(p) >= 2000 && !out.some((w) => w.includes(p)))) return null;
  return out.map((w) => w.replace(/^عبد(?=ال..)/, "عبد "));
}
/** The parts of a cell where the spaces are in the wrong places. */
function badSpaces(text: string, known_: Known): Array<{ raw: string; to: string }> {
  const out: Array<{ raw: string; to: string }> = [];
  for (const run of text.matchAll(/[\u0621-\u063a\u0640-\u0652\u0670]+(?:\s+[\u0621-\u063a\u0640-\u0652\u0670]+)+/g)) {
    const before = known_.runs.get(run[0]);
    if (before) { out.push(...before); continue; }
    if (Date.now() > known_.until) return out;
    const from = out.length;
    const moved: typeof out = [], all = [...run[0].matchAll(WORD)].map((m) => ({ w: plain(m[0]), at: m.index!, end: m.index! + m[0].length }));
    const odd = all.map(({ w }) => w === "ال" || (w.length < 3 ? w !== "و" && odds(w, known_) === Infinity 
      : used(w) < 40 || /^[ةىء]/.test(w)));
    // "عددا لسكان": both are words, but "عدد السكان" is far more usual.
    all.forEach(({ w }, k) => {
      const y = all[k + 1]?.w;
      if (y && w.length >= 4 && w.endsWith("ا") && /^ل[^ل]/.test(y) && y.length >= 4 && odds(w.slice(0, -1), known_) + odds(`ا${y}`, known_) + 0.7 < odds(w, known_) + odds(y, known_)) moved.push({ raw: run[0].slice(all[k].at, all[k + 1].end), to: `${w.slice(0, -1)} ا${y}` }), (odd[k] = odd[k + 1] = false);
    });
    for (let i = 0; i < all.length; i++) {
      if (!odd[i]) continue;
      // The smallest part around it that can be written with the same letters.
      let found: { a: number; z: number; to: string[] } | null = null;
      for (const lost of [false, true]) for (let size = 2; size <= Math.min(7, all.length) && !found; size++) for (let a = Math.max(0, i - size + 1); a <= i && a + size <= all.length && !found; a++) {
        const parts = all.slice(a, a + size).map((x) => x.w), bad = odd.slice(a, a + size).filter(Boolean).length;
        // The whole broken part at once: it neither begins nor ends beside another odd word.
        if (odd[a - 1] || odd[a + size]) continue;
        const to = respace(parts, known_, lost);
        if (!to || to.join(" ").split(" ").length > size + 1 || to.join(" ") === parts.join(" ")) continue;
        // Only one word of it changes: that is not a matter of spaces, it is looked at alone.
        if (parts.length - to.length < 1 && parts.filter((p, k) => to[k] !== p).length < 2) continue;
        if (to.length >= parts.length && parts.slice(1).every((p, k) => to[to.length - parts.length + k + 1] === p)) continue;
        if (to.length >= parts.length && parts.slice(0, -1).every((p, k) => to[k] === p)) continue;
        const kept = parts.filter((p) => to.includes(p)).length;
        // One odd word that only needs another letter is not a matter of spaces.
        if (to.length === size && kept === size - 1) continue;
        if (!lost || bad >= 2 || parts.some((p, k) => odd[a + k] && p.length < 3) || to.length < size) found = { a, z: a + size, to };
      }
      if (!found) continue;
      out.push({ raw: run[0].slice(all[found.a].at, all[found.z - 1].end), to: found.to.join(" ") });
      i = found.z - 1;
    }
    out.push(...moved.filter((m) => !out.some((o) => o.raw.includes(m.raw) || m.raw.includes(o.raw))));
    known_.runs.set(run[0], out.slice(from));
  }
  return out;
}

/** The words to look at in a table (its first row holds the names of the columns). keep = the words the user left as they are. */
export function suspects(rows: unknown[][], keep: string[] = []): Suspect[] {
  const here = new Map<string, number>(), pairs = new Map<string, number>(), at = new Map<string, { cells: Array<[number, number]>; before: string; after: string; names: boolean }>();
  const left = new Set(keep), head = rows[0] ?? [];
  const cells = rows.slice(0, 5000).flatMap((r, i) => r.map((v, c) => ({ i, c, w: typeof v === "string" ? [...v.matchAll(WORD)].map((m) => m[0]) : [] })));
  for (const { w } of cells) w.forEach((x, n) => {
    here.set(plain(x), (here.get(plain(x)) ?? 0) + 1);
    if (n) { const p = `${plain(w[n - 1])} ${plain(x)}`; pairs.set(p, (pairs.get(p) ?? 0) + 1); }
  });
  const often = new Set([...pairs].filter(([, n]) => n > 1).map(([p]) => p));
  // Spaces in the wrong places first: their pieces are not looked at one by one.
  const out: Suspect[] = [], groups = new Map<string, Suspect>(), inside = new Set<string>();
  // A very big table does not keep the window waiting.
  const seen: Known = { here, odds: new Map(), longer: new Map(), runs: new Map(), until: Date.now() + 1500 };
  for (const { i, c, w } of cells) if (w.length > 1) for (const g of badSpaces(String(rows[i][c]), seen)) {
    for (const m of g.raw.matchAll(WORD)) inside.add(`${i}:${c}:${m[0]}`);
    if (left.has(g.raw) || left.has(`${g.raw}@${i}:${c}`)) continue;
    const s = groups.get(g.raw);
    if (!s) groups.set(g.raw, { word: g.raw, to: [g.to], cells: [[i, c]] });
    else if (!s.cells.some(([a, b]) => a === i && b === c)) s.cells.push([i, c]);
  }
  out.push(...groups.values());
  for (const { i, c, w } of cells) w.forEach((x, n) => {
    if (inside.has(`${i}:${c}:${x}`)) return;
    if (left.has(x) || left.has(`${x}@${i}:${c}`) || plain(x).length < 3) return;
    const o = at.get(x);
    if (o) { if (!o.cells.some(([a, b]) => a === i && b === c)) o.cells.push([i, c]); return; }
    at.set(x, { cells: [[i, c]], before: plain(w[n - 1] ?? ""), after: plain(w[n + 1] ?? ""), names: i > 0 && NAMES.test(String(head[c] ?? "")) });
  });
  for (const [raw, o] of at) {
    const w = plain(raw), n = used(w), h = here.get(w) ?? 0;
    if (n >= 40) continue;
    const list = nearWords(w, here, o.before, o.after, often).slice(0, 4);
    if (!list.length) continue;
    const best = list[0], weight = Math.max(...best.to.split(" ").map((x) => (known().get(x) ?? 0) + (here.get(x) ?? 0) * 100));
    // A rare word is only doubtful beside a much more common one; a name of a person needs still more.
    if (n >= 3 && weight < n * 200) continue;
    if (o.names && best.score < 4.2) continue;
    if (best.score < 2.2 || (h >= 4 && best.score < 3)) continue;
    out.push({ word: raw, to: list.filter((x) => x.score > best.score - 2.5).slice(0, 3).map((x) => x.to), cells: o.cells });
  }
  return out.slice(0, 300);
}

/** One word of a cell (or a few that follow one another) takes the place of another, whole words only. */
export const swap = (s: string, word: string, to: string) => s.replace(new RegExp(`(?<![\\u0621-\\u063a\\u0640-\\u0652\\u0670])${word}(?![\\u0621-\\u063a\\u0640-\\u0652\\u0670])`, "g"), () => to);
