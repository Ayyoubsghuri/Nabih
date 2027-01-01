/**
 * Which piece stands on each square of a board in a picture. Nabih learns the pieces of a site from the position a game begins with (there it
 * is known what stands where) and keeps their shapes; for a site it has never seen, the chess signs of the fonts of the computer say it.
 */
import { Chess } from "chess.js";
import fs from "node:fs";
import path from "node:path";
import { STATE } from "./config.ts";
import { type Pixels, type Seen, inCheck, isRed } from "./chess.ts";

const N = 24, TYPES = "pnbrqk";
/** A piece: what is drawn on its square (0 to 9), row by row, and the same without its place and size. */
interface Face { all: Uint8Array; tight: Uint8Array; tall: number; wide: number }
type Set1 = Record<string, Face>;
type Box = { x: number; y: number; size: number };

const rgb = (p: Pixels, x: number, y: number) => { const i = (Math.min(p.height - 1, Math.max(0, Math.round(y))) * p.width + Math.min(p.width - 1, Math.max(0, Math.round(x)))) * 4; return [p.data[i], p.data[i + 1], p.data[i + 2]]; };
const far = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
/** The colour of a square: most of its edge. */
export function groundOf(p: Pixels, b: Box, r: number, c: number): number[] {
  const l = [[0.06, 0.5], [0.94, 0.5], [0.5, 0.05], [0.06, 0.38], [0.94, 0.62], [0.94, 0.38], [0.06, 0.62]].map(([x, y]) => rgb(p, b.x + (c + x) * b.size, b.y + (r + y) * b.size));
  return l.map((v) => ({ v, n: l.filter((w) => far(v, w) < 14).length })).sort((x, y) => y.n - x.n)[0].v;
}
function faceOf(p: Pixels, b: Box, r: number, c: number): Face | null {
  const g = groundOf(p, b, r, c), red = inCheck(p, b, r, c), M = 48, on = new Uint8Array(M * M);
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) {
    const u = (x + 0.5) / M, v = (y + 0.5) / M;
    // The letter or the number of the board in a corner is no piece.
    if (u < 0.04 || u > 0.96 || v < 0.03 || v > 0.97 || (v < 0.27 && (u < 0.2 || u > 0.8)) || (v > 0.78 && (u < 0.07 || u > 0.86))) continue;
    const q = rgb(p, b.x + (c + u) * b.size, b.y + (r + v) * b.size);
    if (far(q, g) >= 24 && !(red && isRed(q))) on[y * M + x] = 1;
  }
  // Holes inside are filled: what is reached from the edge is outside.
  const out = new Uint8Array(M * M), todo: number[] = [];
  for (let i = 0; i < M; i++) todo.push(i, (M - 1) * M + i, i * M, i * M + M - 1);
  while (todo.length) { const i = todo.pop()!; if (out[i] || on[i]) continue; out[i] = 1; const x = i % M; if (x) todo.push(i - 1); if (x < M - 1) todo.push(i + 1); if (i >= M) todo.push(i - M); if (i < M * (M - 1)) todo.push(i + M); }
  let x0 = M, x1 = 0, y0 = M, y1 = 0, n = 0;
  for (let y = 0; y < M; y++) for (let x = 0; x < M; x++) if (!out[y * M + x]) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (n < 60) return null;
  const all = new Uint8Array(N * N), tight = new Uint8Array(N * N), w = x1 - x0 + 1, h = y1 - y0 + 1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let a = 0, t = 0;
    for (let k = 0; k < 9; k++) {
      const u = (x + ((k % 3) + 0.5) / 3) / N, v = (y + (Math.floor(k / 3) + 0.5) / 3) / N;
      if (!out[Math.floor(v * M) * M + Math.floor(u * M)]) a++;
      // The same height for all, the width as it is, from the middle.
      const tx = Math.floor((x0 + x1 + 1) / 2 + (u - 0.5) * h), ty = Math.floor(y0 + v * h);
      if (tx >= 0 && tx < M && !out[ty * M + tx]) t++;
    }
    all[y * N + x] = a; tight[y * N + x] = t;
  }
  return { all, tight, tall: h / M, wide: w / h };
}
const differ = (a: Uint8Array, b: Uint8Array) => { let d = 0, s = 0; for (let i = 0; i < a.length; i++) (d += Math.abs(a[i] - b[i])), (s += a[i] + b[i]); return d / Math.max(1, s); };

// ------------------------------------------------------------------ the pieces that are known
const FILE = path.join(STATE, "chess-pieces.json");
let sets: Set1[] | null = null;
const packed = (s: Set1) => Object.fromEntries(Object.entries(s).map(([k, f]) => [k, [Buffer.from(f.all).toString("base64"), Buffer.from(f.tight).toString("base64"), f.tall, f.wide]]));
function known(): Set1[] {
  if (!sets) try { sets = (JSON.parse(fs.readFileSync(FILE, "utf-8")) as any[]).map((s) => Object.fromEntries(Object.entries(s).map(([k, v]: any) => [k, { all: new Uint8Array(Buffer.from(v[0], "base64")), tight: new Uint8Array(Buffer.from(v[1], "base64")), tall: v[2], wide: v[3] }]))); } catch { sets = []; }
  return sets!;
}
export const forgetPieces = () => { sets = []; fonts = null; fs.rmSync(FILE, { force: true }); };
/** From a position that is known: its letters from the top left ("rnbqkbnr…", "." for empty), as the picture shows it. */
export function learnPieces(p: Pixels, b: Box, letters: string) {
  const one: Set1 = {};
  for (let i = 0; i < 64; i++) if (letters[i] !== "." && !one[letters[i]]) { const f = faceOf(p, b, i >> 3, i % 8); if (f) one[letters[i]] = f; }
  if (Object.keys(one).length < 12) return;
  const l = known();
  if (l.some((s) => Object.keys(one).every((k) => differ(s[k].all, one[k].all) < 0.06))) return;
  sets = [one, ...l].slice(0, 12);
  try { fs.mkdirSync(path.dirname(FILE), { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(sets.map(packed))); } catch { /* known until Nabih is closed */ }
}
/** How high the pieces are beside the king, in most drawings. */
const TALL: Record<string, number> = { p: 0.76, n: 0.9, b: 0.96, r: 0.84, q: 0.97, k: 1 };
/** And how much of the square they fill, beside the largest. */
const AREA: Record<string, number> = { p: 0.52, n: 0.85, b: 0.72, r: 0.8, q: 0.92, k: 0.97 };
/** The signs of the fonts: another drawing, but a knight is a knight. */
let fonts: Set1[] | null = null;
async function fromFonts(): Promise<Set1[]> {
  if (fonts) return fonts;
  const { createCanvas, GlobalFonts } = await import("@napi-rs/canvas"), have = new Set(GlobalFonts.families.map((f) => f.family)), out: Set1[] = [];
  for (const font of ["Segoe UI Symbol", "DejaVu Sans", "FreeSerif", "Arial Unicode MS", "MS Gothic", "Noto Sans Symbols2", "Noto Sans Symbols 2"].filter((f) => have.has(f))) {
    const c = createCanvas(600, 100), x = c.getContext("2d"), one: Set1 = {};
    x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 100); x.fillStyle = "#000"; x.textAlign = "center"; x.font = `80px "${font}"`;
    [..."♟♞♝♜♛♚"].forEach((t, i) => x.fillText(t, i * 100 + 50, 78));
    const p = { width: 600, height: 100, data: x.getImageData(0, 0, 600, 100).data };
    [...TYPES].forEach((t, i) => { const f = faceOf(p, { x: 0, y: 0, size: 100 }, 0, i); if (f) (one[t] = f), (one[t.toUpperCase()] = f); });
    if (Object.keys(one).length === 12) out.push(one);
  }
  return (fonts = out);
}

// ------------------------------------------------------------------ a position
export interface Read { fen: string; me: "w" | "b"; /** From a design that was learned: as good as sure. */ sure: boolean }
/** Whose move was the last one: sites colour its two squares, one of them empty. */
/** The squares that are lit in another colour than the others. */
export function litSquares(p: Pixels, b: Box): number[] {
  const g = Array.from({ length: 64 }, (_, i) => groundOf(p, b, i >> 3, i % 8)), mid = (odd: number) => { const l = g.filter((_, i) => ((i >> 3) + (i % 8)) % 2 === odd); return [0, 1, 2].map((k) => l.map((v) => v[k]).sort((x, y) => x - y)[16]); }, two = [mid(0), mid(1)];
  return g.map((v, i) => (far(v, two[((i >> 3) + (i % 8)) % 2]) > 16 ? i : -1)).filter((i) => i >= 0);
}
export function lastMover(p: Pixels, b: Seen): "w" | "b" | null {
  const lit = litSquares(p, b), full = lit.filter((i) => b.squares[i] !== ".");
  return lit.length === 2 && full.length === 1 ? (b.squares[full[0]] as "w" | "b") : null;
}
export async function readPosition(p: Pixels, b: Seen, mine1?: "w" | "b"): Promise<Read | null> {
  const faces = Array.from({ length: 64 }, (_, i) => (b.squares[i] === "." ? null : faceOf(p, b, i >> 3, i % 8))), at = [...faces.keys()].filter((i) => b.squares[i] !== ".");
  if (at.length < 2 || at.some((i) => !faces[i])) return null;
  const with1 = (s: Set1, how: "all" | "tight") => {
    const l = at.map((i) => ({ i, by: [...TYPES].map((t) => { const k = b.squares[i] === "w" ? t.toUpperCase() : t, f = faces[i]!; return { k, d: how === "all" ? differ(f.all, s[k].all) : differ(f.tight, s[k].tight) }; }).sort((x, y) => x.d - y.d) }));
    return { l, mean: l.reduce((n, x) => n + x.by[0].d, 0) / l.length, worst: Math.max(...l.map((x) => x.by[0].d)) };
  };
  const mine = known().map((s) => with1(s, "all")).sort((x, y) => x.mean - y.mean)[0], sure = Boolean(mine && mine.mean < 0.1 && mine.worst < 0.3);
  let letters = Array.from({ length: 64 }, () => ".");
  if (sure) for (const x of mine.l) letters[x.i] = x.by[0].k;
  else {
    // Every font says what it sees; the heights help: a pawn is the smallest, a king or a queen the tallest.
    const l = (await fromFonts()).map((s) => with1(s, "tight"));
    if (!l.length) return null;
    for (const side of ["w", "b"]) {
      const own = at.filter((i) => b.squares[i] === side), tallest = Math.max(...own.map((i) => faces[i]!.tall)), area = (i: number) => faces[i]!.all.reduce((n, v) => n + v, 0), largest = Math.max(...own.map(area)), score = new Map<number, Record<string, number>>();
      for (const i of own) {
        const s: Record<string, number> = {};
        for (const t of TYPES) { const k = side === "w" ? t.toUpperCase() : t; s[k] = l.reduce((n, x) => n + x.l.find((y) => y.i === i)!.by.find((y) => y.k === k)!.d, 0) / l.length + 0.2 * Math.abs(faces[i]!.tall / tallest - TALL[t]) + 0.3 * Math.abs(area(i) / largest - AREA[t]); }
        score.set(i, s);
      }
      const K = side === "w" ? "K" : "k", best = (i: number, not = "") => Object.entries(score.get(i)!).filter(([k]) => k !== not).sort((x, y) => x[1] - y[1])[0];
      // One king for each side: where it fits best against everything else.
      const king = own.sort((i, j) => score.get(i)![K] - best(i, K)[1] - (score.get(j)![K] - best(j, K)[1]))[0];
      for (const i of own) letters[i] = i === king ? K : best(i, K)[0];
    }
  }
  // Which side is below: the pawns go away from their king's side.
  const row = (k: string) => { const l = [...letters.keys()].filter((i) => (k === "w" ? /[A-Z]/ : /[a-z]/).test(letters[i])); return l.reduce((n, i) => n + (i >> 3), 0) / Math.max(1, l.length); };
  const me = mine1 ?? (row("w") >= row("b") ? "w" : "b"), last = lastMover(p, b);
  if (me === "b") letters = letters.reverse();
  if (letters.filter((x) => x === "K").length !== 1 || letters.filter((x) => x === "k").length !== 1 || letters.some((x, i) => /p/i.test(x) && (i < 8 || i > 55)) || letters.filter((x) => x === "P").length > 8 || letters.filter((x) => x === "p").length > 8) return null;
  const board = Array.from({ length: 8 }, (_, r) => letters.slice(r * 8, r * 8 + 8).join("").replace(/\.+/g, (x) => String(x.length))).join("/");
  const castle = `${letters[60] === "K" ? `${letters[63] === "R" ? "K" : ""}${letters[56] === "R" ? "Q" : ""}` : ""}${letters[4] === "k" ? `${letters[7] === "r" ? "k" : ""}${letters[0] === "r" ? "q" : ""}` : ""}` || "-";
  const with2 = (turn: "w" | "b") => { try { const g = new Chess(`${board} ${turn} ${castle} - 0 20`), other = turn === "w" ? "b" : "w"; return g.isAttacked(g.findPiece({ type: "k", color: other })[0], turn) ? null : g.fen(); } catch { return null; } };
  // In a game that is followed the side is known, and that it is its turn.
  if (mine1) { const fen = with2(mine1); return fen ? { fen, me, sure } : null; }
  const turn = last ? (last === "w" ? "b" : "w") : me, fen = with2(turn) ?? with2(turn === "w" ? "b" : "w");
  return fen ? { fen, me, sure } : null;
}
