/**
 * Arabic in the window of cmd. Windows Terminal draws every line from left to right, so Arabic comes out backwards
 * (github.com/microsoft/terminal/issues/538). Here a line is put in the order in which it must be seen, with the rules
 * of Unicode for mixed text: names and sentences from right to left, numbers, dates and Latin words as they are.
 * Seen on Windows (scripts/test-arabic.ps1): the window of cmd and Terminal 1.19 and later need it, Terminal 1.18 does not.
 */
import bidiFactory from "bidi-js";

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/;
// eslint-disable-next-line no-control-regex
const SGR = /\x1b\[[0-9;]*m/y;
const STRONG = /\p{L}/u;
/** The borders of a table and the marks Nabih puts before a line: they stay in their place. */
const FIXED = /[│|\t▌›❯└●]/;
let bidi;
export const hasArabic = (s) => RTL.test(s);
/** The direction of a text: that of its first letter. */
export const sideOf = (s) => {
  // eslint-disable-next-line no-control-regex
  const c = STRONG.exec(s.replace(/\x1b\[[0-9;]*m/g, ""));
  return c ? (RTL.test(c[0]) ? "rtl" : "ltr") : null;
};

/** The letters (each with its marks) of a line and their colours. */
function letters(s) {
  const l = [];
  let style = "";
  for (let i = 0; i < s.length; ) {
    SGR.lastIndex = i;
    const m = SGR.exec(s);
    if (m) {
      style = /^\x1b\[0?m$/.test(m[0]) ? "" : style + m[0];
      i += m[0].length;
      continue;
    }
    const c = String.fromCodePoint(s.codePointAt(i));
    i += c.length;
    // A mark, a joiner or a variation stays with its letter.
    if (l.length && /^[\p{M}\u200c\u200d\ufe0f]$/u.test(c)) l[l.length - 1].t += c;
    else l.push({ t: c, s: style });
  }
  return { l, style };
}

/** Lam-alef is one sign: Terminal draws the two letters with their halves exchanged. [after a letter that joins, alone] */
const LAM = { "\u0627": ["\ufefc", "\ufefb"], "\u0623": ["\ufef8", "\ufef7"], "\u0625": ["\ufefa", "\ufef9"], "\u0622": ["\ufef6", "\ufef5"] };
const JOINS = /[\u0626\u0628\u062a-\u062e\u0633-\u063a\u0640-\u0647\u064a\u067e\u0686\u06a9\u06af\u06a4\u06ad]/;
function signs(l) {
  const r = [];
  for (const x of l) {
    const p = r[r.length - 1];
    const both = p?.t[0] === "\u0644" && LAM[x.t[0]];
    if (both) Object.assign(p, { t: both[JOINS.test(r[r.length - 2]?.t[0] ?? "") ? 0 : 1] + p.t.slice(1) + x.t.slice(1), n: p.n + x.t.length });
    else r.push({ ...x, n: x.t.length });
  }
  return r;
}

/** The places of the letters of one text, from left to right. */
function order(l, side) {
  bidi ??= bidiFactory();
  // One unit for each letter, whatever its length: only its kind counts.
  // "9 796", "06 12 34" and "2026-05-16" are one number: their parts are not turned.
  const text = l.map((x) => (x.t.codePointAt(0) > 0xffff ? "\ufffc" : x.t[0])).join("").replace(/(?<=\d)[ -](?=\d)/g, ":");
  const levels = bidi.getEmbeddingLevels(text, side);
  const at = Array.from(text, (_, i) => i);
  for (const [a, b] of bidi.getReorderSegments(text, levels)) {
    const part = at.slice(a, b + 1).reverse();
    at.splice(a, part.length, ...part);
  }
  return at.map((i) => ({ i, odd: Boolean(levels.levels[i] & 1), t: levels.levels[i] & 1 ? (bidi.getMirroredCharacter(l[i].t) ?? l[i].t) : l[i].t }));
}

/**
 * A row as it must be sent to the window. The columns of a table (│ or |) stay in their place, each one with its own direction.
 * @param {string} row @param {"rtl" | "ltr" | null} [side] the direction of the paragraph, when the row is only a part of it
 */
export function turned(row, side = null) {
  if (!hasArabic(row)) return row;
  const { l, style } = letters(row);
  const out = [];
  const cuts = [-1, ...l.flatMap((x, i) => (FIXED.test(x.t) ? [i] : [])), l.length];
  for (let k = 0; k + 1 < cuts.length; k++) {
    let a = cuts[k] + 1;
    let b = cuts[k + 1];
    // The margins stay where they are.
    while (a < b && l[a].t === " ") out.push(l[a++]);
    const after = [];
    while (b > a && l[b - 1].t === " ") after.unshift(l[--b]);
    const part = signs(l.slice(a, b));
    // One place less for each lam-alef: the next column must not move.
    if (cuts[k + 1] < l.length) for (let n = b - a - part.length; n > 0; n--) after.push({ t: " ", s: l[b - 1].s });
    if (part.some((x) => RTL.test(x.t))) for (const o of order(part, (cuts.length === 2 && side) || sideOf(part.map((x) => x.t).join("")) || "ltr")) out.push({ t: o.t, s: part[o.i].s });
    else out.push(...part);
    out.push(...after);
    if (cuts[k + 1] < l.length) out.push(l[cuts[k + 1]]);
  }
  let s = "";
  let now = "";
  for (const x of out) {
    if (x.s !== now) s += `${now ? "\x1b[0m" : ""}${(now = x.s)}`;
    s += x.t;
  }
  // The colour goes on after the row as it would have done.
  return now === style ? s : `${s}${now ? "\x1b[0m" : ""}${style}`;
}

/** Does this window put Arabic in order by itself? It is asked what it can do (DA1): only Terminal before 1.19 answers so. */
export function ordersArabic(input, out) {
  return new Promise((done) => {
    let got = "";
    const raw = input.isRaw;
    const end = () => {
      clearTimeout(timer);
      input.off("data", hear);
      input.pause();
      input.setRawMode(raw);
      // eslint-disable-next-line no-control-regex
      const said = /\x1b\[\?([\d;]*)c/.exec(got);
      // What was typed meanwhile is not lost.
      const rest = said ? got.replace(said[0], "") : got;
      if (rest) input.unshift(Buffer.from(rest));
      const can = said?.[1].split(";") ?? [];
      done(can[0] === "61" && !can.includes("1") && !can.includes("21"));
    };
    const hear = (b) => {
      got += b.toString("utf-8");
      // eslint-disable-next-line no-control-regex
      if (/\x1b\[\?[\d;]*c/.test(got)) end();
    };
    const timer = setTimeout(end, 400);
    input.setRawMode(true);
    input.on("data", hear);
    input.resume();
    out.write("\x1b[c");
  });
}

/**
 * A line being typed, cut in rows of `columns` after a prompt of `first` columns (as readline does): how it is seen, and the
 * column of the cursor in its row, when it is before the unit `cursor`. Null when there is nothing to turn.
 */
export function typed(line, cursor, width, first = 0, columns = Infinity) {
  if (!hasArabic(line) || /[\r\n]/.test(line)) return null;
  const side = sideOf(line) ?? "ltr";
  const rows = [{ l: [], w: first }];
  for (const x of signs(letters(line).l)) {
    const w = width(x.t[0]) + (x.n > x.t.length ? 1 : 0);
    let row = rows[rows.length - 1];
    if (row.w + w > columns) rows.push((row = { l: [], w: 0 }));
    row.l.push(x);
    row.w += w;
  }
  let n = 0;
  let column = null;
  let text = "";
  rows.forEach(({ l }, k) => {
    const start = k ? 0 : first;
    const seen = order(l, side);
    const end = n + l.reduce((s, x) => s + x.n, 0);
    const lastRow = k === rows.length - 1;
    if (cursor >= n && (cursor < end || lastRow) && l.length) {
      let at = 0;
      for (let u = n; at < l.length && u < cursor; at++) u += l[at].n;
      // Between lam and alef there is no place.
      const last = at >= l.length;
      const x = seen.findIndex((o) => o.i === (last ? l.length - 1 : at));
      const before = seen.slice(0, x).reduce((s, o) => s + width(o.t), 0);
      // Before a letter: on it. At the end: just after the last one, on its side.
      column = Math.max(0, start + (!last ? before : seen[x].odd ? before - 1 : before + width(seen[x].t)));
    }
    n = end;
    text += seen.map((o) => o.t).join("") + (lastRow ? "" : " ".repeat(l.filter((x) => x.n > x.t.length).length));
  });
  return { text, column };
}
