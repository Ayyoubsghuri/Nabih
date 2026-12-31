/**
 * The columns of a table read from a scan are checked by what they hold: a date that does not exist, a card or telephone number with
 * another length, a row number that is missing or repeated, a total that does not add up. Nothing is corrected: the user decides.
 */
import type { Suspect } from "./spelling.ts";

/** A figure read in two ways: a text of its row, what is kept, what the other reading said (scanBoard.ts). */
export interface Twice { row: string; now: string; other: string }
/** r counts from the row of the names (0). to: what it surely is, when the column says it. */
export interface Odd { r: number; c: number; why: [string, string]; to?: string }

const latin = (s: string) => s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[\u200e\u200f\u061c]/g, "").trim();
/** 1.245 · 3.450.000,00 · 12,5 as a number; null for a text, a percentage or an empty cell. */
export function figure(s: string): number | null {
  const t = latin(s).replace(/٬/g, ".").replace(/٫/g, ",").replace(/[\s\u00a0\u202f]/g, "");
  if (!/^-?\d[\d.,]*$/.test(t)) return null;
  const last = Math.max(t.lastIndexOf(","), t.lastIndexOf(".")), after = t.length - last - 1, marks = t.replace(/[^.,]/g, "");
  // Groups of three are thousands; the last mark before one or two digits begins the decimals.
  const whole = last < 0 || (after === 3 && new Set(marks).size === 1);
  const n = Number(whole ? t.replace(/[.,]/g, "") : `${t.slice(0, last).replace(/[.,]/g, "")}.${t.slice(last + 1)}`);
  return Number.isFinite(n) ? n : null;
}
export const TOTAL = /^(grand\s+)?(total|totaux|somme|sum|المجموع|مجموع|الإجمالي|الاجمالي|المجموع العام)\b|^(المجموع|مجموع|الإجمالي|الاجمالي)/i;
const spaced = (n: number) => Number(n.toFixed(2)).toLocaleString("fr-FR", { minimumFractionDigits: Number.isInteger(Number(n.toFixed(2))) ? 0 : 2 }).replace(/[\u202f\u00a0]/g, " ");
const most = <T>(l: T[]): [T | undefined, number] => { const n = new Map<T, number>(); for (const x of l) n.set(x, (n.get(x) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1])[0] ?? [undefined, 0]; };

interface Cell { r: number; s: string }
const DATE = /^(\d{1,4})\s*[/.\-\\]\s*(\d{1,2})\s*[/.\-\\]\s*(\d{1,4})$/;
const days = (y: number, m: number) => new Date(Date.UTC(y || 2000, m, 0)).getUTCDate();
/** The three numbers as a day that exists. Only a year known: 00/00/1965. */
const isDay = (d: number, m: number, y: number, long: boolean) => ((d === 0 && m === 0) || (m >= 1 && m <= 12 && d >= 1 && d <= days(y, m))) && (!long || (y >= 1850 && y <= 2100));
function dates(col: Cell[]): Array<Omit<Odd, "c">> | null {
  const read = col.map((x) => ({ ...x, m: DATE.exec(x.s) })), some = read.filter((x) => x.m);
  if (some.length < 3 || some.length < col.length * 0.7) return null;
  const fits = (m: RegExpExecArray, american: boolean) => {
    const [a, b, z] = [m[1], m[2], m[3]];
    if (a.length === 3 || z.length === 3 || (a.length === 4 && z.length === 4)) return false;
    if (a.length === 4) return isDay(Number(z), Number(b), Number(a), true);
    return american ? isDay(Number(b), Number(a), Number(z), z.length === 4) : isDay(Number(a), Number(b), Number(z), z.length === 4);
  };
  const usual = some.filter((x) => fits(x.m!, false)).length, american = some.filter((x) => fits(x.m!, true)).length > usual;
  const bad = read.filter((x) => (x.m ? !fits(x.m, american) : /\d/.test(x.s) && !/^\d{4}$/.test(x.s) && !/\p{L}{2}/u.test(x.s) && x.s.replace(/\D/g, "").length >= 5));
  // Too many of them: it is another kind of number.
  return bad.length > Math.max(2, col.length * 0.3) ? null : bad.map((x) => ({ r: x.r, why: ["This date does not exist", "هذا التاريخ غير ممكن"] }));
}

const CARD = /\b(cin|cnie|cni|cne|cnss|ppr|rib|ice|matricule|passeport|t[ée]l\w*|gsm|phone|mobile|portable|som|massar)\b|بطاق|هاتف|الهاتف|التأجير|جواز|مسار|ب\.?\s?و\.?\s?ت|ب\.?\s?ت\.?\s?و/i;
function cards(col: Cell[], head: string): Array<Omit<Odd, "c">> | null {
  // Two telephones in one cell are not one number.
  const list = col.filter((x) => !/[/\n,;]/.test(x.s)).map((x) => ({ ...x, k: x.s.toUpperCase().replace(/[\s.\-_]/g, "").replace(/^(\+|00)212(?=\d{9}$)/, "0") })).filter((x) => /\d/.test(x.k));
  if (list.length < 5 || list.length < col.length * 0.7) return null;
  const lettered = list.filter((x) => /^[A-Z]{1,3}\d{3,}$/.test(x.k)), named = CARD.test(head), zero = list.filter((x) => /^0\d{5,}$/.test(x.k)), plain = list.filter((x) => /^\d{4,}$/.test(x.k));
  const kind = lettered.length >= list.length * 0.75 ? lettered : zero.length >= list.length * 0.75 || (named && plain.length >= list.length * 0.75) ? plain : null;
  if (!kind) return null;
  const bad: Array<Omit<Odd, "c">> = [], [long, n] = most(kind.map((x) => x.k.length)), same = kind.length >= 5 && n >= kind.length * 0.8;
  for (const x of list) {
    // O in place of 0, a letter lost or among the digits.
    if (!kind.includes(x)) bad.push({ r: x.r, why: ["Not written like the other numbers of this column", "لا يشبه أرقام هذا العمود"] });
    else if (same && x.k.length !== long) bad.push({ r: x.r, why: [`${x.k.length} characters, the others of this column have ${long}`, `${x.k.length} رموز، وباقي العمود ${long}`] });
  }
  return bad.length > Math.max(2, list.length * 0.3) ? null : bad;
}

const NUMBERED = /^(n|n°|nº|n\.|no|num\w*|nr|#|ordre|n° d'ordre|رقم|الرقم|ر\.?\s?ت|رت|ت\.?\s?ر|الرتبة|رقم الترتيب|الرقم الترتيبي|العدد الترتيبي|col_\d+)$/i;
function numbers(col: Cell[], head: string, side: boolean): Array<Omit<Odd, "c">> | null {
  const list = col.flatMap((x) => (/^\d{1,5}[.)]?$/.test(x.s) ? [{ ...x, v: parseInt(x.s, 10) }] : []));
  if ((!side && !NUMBERED.test(head)) || list.length < 5 || list.length < col.length * 0.8) return null;
  // By rows: an empty cell between 4 and 6 is a 5.
  const [, n] = most(list.map((x) => x.v - x.r)), follow = list.filter((x, i) => i && x.v - list[i - 1].v === x.r - list[i - 1].r).length;
  if (n < list.length * 0.5 && follow < (list.length - 1) * 0.7) return null;
  if (follow < (list.length - 1) * 0.6) return null;
  const bad: Array<Omit<Odd, "c">> = [], end = (x: { s: string }) => /[.)]$/.exec(x.s)?.[0] ?? "";
  let at = list[0].v - list[0].r;
  // The first number is wrong when the ones after it agree with one another.
  if (list[1].v - list[1].r !== at && list[2].v - list[2].r === list[1].v - list[1].r) {
    const v = list[1].v - list[1].r + list[0].r;
    if (v > 0) bad.push({ r: list[0].r, why: [`The next one is ${list[1].v}`, `الموالي ${list[1].v}`], to: `${v}${end(list[0])}` });
    at = list[1].v - list[1].r;
  }
  for (let i = bad.length || list[1].v - list[1].r === at ? 1 : 0; i < list.length; i++) {
    const x = list[i], should = at + x.r, next = list[i + 1];
    if (x.v === should) continue;
    const before = list[i - 1];
    // The one before and the one after agree: this one was misread.
    if (next && next.v - next.r === at) bad.push({ r: x.r, why: [`Between ${should - 1} and ${should + 1}`, `بين ${should - 1} و${should + 1}`], to: `${should}${end(x)}` });
    else {
      // Another list begins.
      if (x.v !== 1) bad.push({ r: x.r, why: before && x.v === before.v ? [`${x.v} is there twice`, `الرقم ${x.v} مكرر`] : before && x.v > should && x.v - should <= 20 ? [x.v - should === 1 ? `${should} is missing before it` : `${should} to ${x.v - 1} are missing before it`, x.v - should === 1 ? `الرقم ${should} ناقص قبله` : `الأرقام من ${should} إلى ${x.v - 1} ناقصة قبله`] : [`After ${should - 1} comes ${should}`, `بعد ${should - 1} يأتي ${should}`] });
      if (next || x.v === 1) at = x.v - x.r;
    }
  }
  return bad.length > Math.max(2, list.length * 0.25) ? null : bad;
}

/** The total of the last row against its column, when there is only one total. */
function totals(rows: string[][]): Odd[] {
  const end = rows.length - 1, at = rows.flatMap((r, i) => (i && r.some((x) => TOTAL.test(x)) ? [i] : []));
  if (at.length !== 1 || at[0] !== end || end < 3) return [];
  return rows[0].flatMap((_, c) => {
    const col = rows.slice(1).map((r) => figure(r[c] ?? "")), said = col.at(-1), parts = col.slice(0, -1);
    if (said == null || parts.some((x, i) => x === null && /\d/.test(rows[i + 1][c] ?? "")) || parts.filter(Boolean).length < 2) return [];
    const sum = parts.reduce<number>((n, x) => n + (x ?? 0), 0), off = Math.abs(sum - said);
    // An average or a rate at the foot of a column is no sum: only a near miss is told.
    return off < 0.011 || off > Math.abs(said) * 0.2 ? [] : [{ r: end, c, why: [`The column adds up to ${spaced(sum)}: a figure above or this total is wrong`, `مجموع العمود هو ${spaced(sum)}: رقم في العمود أو هذا المجموع غير صحيح`] as [string, string] }];
  });
}

/** The cells that do not fit their column; the first row holds the names. */
export function oddCells(all: unknown[][]): Odd[] {
  const rows = all.slice(0, 5000).map((r) => r.map((v) => latin(String(v ?? "")))), width = rows[0]?.length ?? 0;
  if (rows.length < 4) return [];
  const body = rows.slice(1).flatMap((r, i) => (r.some((x) => TOTAL.test(x)) ? [] : [{ r, i: i + 1 }])), out: Odd[] = totals(rows);
  // The number of a row stands at one side; an empty column may be beside it.
  for (let c = 0; c < width; c++) {
    const col = body.flatMap(({ r, i }) => (r[c] ? [{ r: i, s: r[c] }] : [])), head = rows[0][c].replace(/\s+/g, " ");
    if (col.length < 3 || col.filter((x) => /\d/.test(x.s)).length < col.length * 0.7) continue;
    const bad = dates(col) ?? numbers(col, head, c === 0 || c === width - 1) ?? cards(col, head) ?? [];
    out.push(...bad.map((x) => ({ ...x, c })));
  }
  return out;
}

const alike = (a: string, b: string) => { const [x, y] = [latin(a), latin(b)]; return x === y || (figure(x) !== null && figure(x) === figure(y)); };
/** What to check in a table of a scan: the cells that do not fit their column, and the figures that were read in two ways. */
export function columnSuspects(all: unknown[][], keep: string[] = [], twice: Twice[] = []): Suspect[] {
  const rows = all.map((r) => r.map((v) => String(v ?? ""))), left = new Set(keep), out = new Map<string, Suspect>();
  const add = (r: number, c: number, why: [string, string], to?: string) => {
    const word = rows[r]?.[c]?.trim(), k = `${r}:${c}`, s = out.get(k);
    if (!word || left.has(`${word}@${k}`)) return;
    if (!s) out.set(k, { word, to: to ? [to] : [], cells: [[r, c]], why });
    else if (to && !s.to.includes(to)) s.to.push(to);
  };
  for (const o of oddCells(rows)) add(o.r, o.c, o.why, o.to);
  for (const t of twice) {
    if (!t.now.trim()) continue;
    const line = /^#(\d+)$/.exec(t.row), at = rows.flatMap((r, i) => (line || r.some((x) => x.trim() === t.row.trim()) ? r.flatMap((x, c) => (alike(x, t.now) ? [[i, c]] : [])) : []));
    // Without a name for its row, it is marked only where it cannot be another one.
    if (!at.length || (line && at.length > 1)) continue;
    const other = t.other.trim(), sum = other.startsWith("Σ");
    for (const [r, c] of at.slice(0, 1)) {
      if (sum) { if (!out.has(`${r}:${c}`)) add(r, c, [`The column adds up to ${other.slice(1).trim()}`, `مجموع العمود هو ${other.slice(1).trim()}`]); }
      else add(r, c, ["Read in two ways", "قُرئ بطريقتين"], other && other !== "—" && !alike(other, t.now) ? other : undefined);
    }
  }
  return [...out.values()].slice(0, 300);
}
