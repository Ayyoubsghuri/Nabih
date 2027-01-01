/**
 * Chess on a board that is on the screen (a site or a program), against the computer. The model plays: it chooses each move. Here is what it
 * cannot do itself: see the board in a picture, know what the other side played, know good moves, and put the piece on its square.
 * A picture only tells where white and black pieces stand; with the game from its beginning, that says which move was played.
 */
import { Chess, type Move, type Square } from "chess.js";
import { AsyncLocalStorage } from "node:async_hooks";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MATE, think } from "./chessMind.ts";
import { lastMover, litSquares, learnPieces, readPosition } from "./chessEyes.ts";
import type { ToolOutput } from "./files.ts";
import { type Win, aim, onPc, playing, stepAside } from "./windows.ts";

// ------------------------------------------------------------------ good moves
/** The best moves, best first. before: the positions of the game so far: to come back to one of them again is a draw, not what a side that wins wants. */
export function goodMoves(fen: string, ms = 600, before: string[] = []): Array<{ san: string; from: string; to: string; score: number }> {
  const g = new Chess(fen);
  return think(fen, ms, before, 3, g.moves().length).map(({ from, to, promotion, score }) => {
    const x = g.move({ from, to, promotion });
    g.undo();
    return { san: x.san, from: x.from, to: x.to, score };
  });
}
/** What the model chooses from: the best move, and others only when they are as good (100 = one pawn). A checkmate is not put off. */
export const toChoose = <T extends { score: number }>(l: T[]): T[] => l.filter((x, i) => !i || (l[0].score < MATE - 200 && x.score >= l[0].score - 12));

// ------------------------------------------------------------------ the board in a picture
export interface Pixels { width: number; height: number; data: Uint8ClampedArray | Uint8Array }
export interface Seen { x: number; y: number; size: number; /** 64 letters, from the top left: "." empty, "w" or "b" a piece. */ squares: string }
/** Eight by eight squares of two colours, wherever they are and however large. */
export function findBoard(p: Pixels, near?: { x: number; y: number; size: number }): Seen | null {
  if (near && near.x + near.size * 8 <= p.width && near.y + near.size * 8 <= p.height && isBoard(p, near)) return { ...near, squares: standing(p, near) };
  // The colours there is most of.
  const count = new Map<number, number>(), at = (x: number, y: number) => (y * p.width + x) * 4;
  for (let y = 0; y < p.height; y += 5) for (let x = 0; x < p.width; x += 5) { const i = at(x, y), k = ((p.data[i] >> 3) << 10) | ((p.data[i + 1] >> 3) << 5) | (p.data[i + 2] >> 3); count.set(k, (count.get(k) ?? 0) + 1); }
  const often = [...count].sort((a, b) => b[1] - a[1]).slice(0, 12).filter(([, n]) => n * 25 > 1500).map(([k]) => [((k >> 10) & 31) * 8 + 4, ((k >> 5) & 31) * 8 + 4, (k & 31) * 8 + 4]);
  const is = (x: number, y: number, c: number[]) => { const i = at(x, y); return Math.abs(p.data[i] - c[0]) < 13 && Math.abs(p.data[i + 1] - c[1]) < 13 && Math.abs(p.data[i + 2] - c[2]) < 13; };
  let best: { x: number; y: number; size: number } | null = null, most = 0;
  for (let i = 0; i < often.length; i++) for (let j = i + 1; j < often.length; j++) {
    const [a, b] = [often[i], often[j]];
    if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 40) continue;
    // Where one colour becomes the other: the lines between the squares.
    const cols = new Float64Array(p.width), rows = new Float64Array(p.height);
    for (let y = 2; y < p.height - 2; y += 3) for (let x = 2; x < p.width - 2; x++) if ((is(x - 2, y, a) && is(x + 1, y, b)) || (is(x - 2, y, b) && is(x + 1, y, a))) cols[x]++;
    for (let x = 2; x < p.width - 2; x += 3) for (let y = 2; y < p.height - 2; y++) if ((is(x, y - 2, a) && is(x, y + 1, b)) || (is(x, y - 2, b) && is(x, y + 1, a))) rows[y]++;
    const [cx, cy] = [seven(cols), seven(rows)];
    for (const u of cx) for (const v of cy) {
      const size = (u.size + v.size) / 2, box = { x: u.at - u.size, y: v.at - v.size, size };
      if (Math.abs(u.size - v.size) > 1.2 || u.sum + v.sum <= most || box.x < -2 || box.y < -2 || box.x + 8 * size > p.width + 2 || box.y + 8 * size > p.height + 2 || !isBoard(p, box)) continue;
      (most = u.sum + v.sum), (best = box);
    }
  }
  return best && { ...best, squares: standing(p, best) };
}
/** The seven lines at the same distance that fit best: the first one, and the distance. */
function seven(n: Float64Array): Array<{ at: number; size: number; sum: number }> {
  const wide = (i: number) => (n[i - 1] ?? 0) + (n[i] ?? 0) + (n[i + 1] ?? 0), peaks = [...n.keys()].filter((i) => wide(i) > 8 && n[i] > 0 && wide(i) >= wide(i - 1) && wide(i) > wide(i + 1)).sort((a, b) => wide(b) - wide(a)).slice(0, 24), out: Array<{ at: number; size: number; sum: number }> = [];
  for (const a of peaks) for (const b of peaks) if (b > a) for (let d = 1; d <= 6; d++) {
    const size = (b - a) / d;
    if (size < 18) break;
    for (let k = 0; k + d <= 6; k++) {
      const at = a - k * size, l = Array.from({ length: 7 }, (_, i) => wide(Math.round(at + i * size)));
      if (Math.min(...l) > 3) out.push({ at, size, sum: l.reduce((s, v) => s + v, 0) });
    }
  }
  return out.sort((x, y) => y.sum - x.sum).slice(0, 6);
}
const rgb = (p: Pixels, x: number, y: number) => { const i = (Math.min(p.height - 1, Math.max(0, Math.round(y))) * p.width + Math.min(p.width - 1, Math.max(0, Math.round(x)))) * 4; return [p.data[i], p.data[i + 1], p.data[i + 2]]; };
const far = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
/** The ground of a square: what most of its edge is made of (a letter or a number stands in one corner). */
function ground(p: Pixels, b: { x: number; y: number; size: number }, r: number, c: number): number[] {
  const l = [[0.08, 0.5], [0.92, 0.5], [0.5, 0.06], [0.08, 0.35], [0.92, 0.65], [0.92, 0.35], [0.08, 0.65]].map(([dx, dy]) => rgb(p, b.x + (c + dx) * b.size, b.y + (r + dy) * b.size));
  return l.map((v) => ({ v, n: l.filter((w) => far(v, w) < 14).length })).sort((x, y) => y.n - x.n)[0].v;
}
/** The light and the dark squares take turns; two or three may have another colour (the last move, a check). */
function isBoard(p: Pixels, b: { x: number; y: number; size: number }): boolean {
  const g = Array.from({ length: 64 }, (_, i) => ground(p, b, i >> 3, i % 8)), mid = (odd: number) => { const l = g.filter((_, i) => ((i >> 3) + (i % 8)) % 2 === odd); return [0, 1, 2].map((k) => l.map((v) => v[k]).sort((x, y) => x - y)[16]); }, [a, c] = [mid(0), mid(1)];
  return far(a, c) > 24 && g.filter((v, i) => far(v, ((i >> 3) + (i % 8)) % 2 ? c : a) < 22).length >= 54;
}
/** Sites put a red light behind a king in check: it is no part of the piece. */
export const isRed = (v: number[]) => v[0] - Math.max(v[1], v[2]) > 28;
export function inCheck(p: Pixels, b: { x: number; y: number; size: number }, r: number, c: number): boolean {
  let n = 0, all = 0;
  for (let y = 0.06; y < 0.95; y += 0.06) for (let x = 0.06; x < 0.95; x += 0.06) (all++, isRed(rgb(p, b.x + (c + x) * b.size, b.y + (r + y) * b.size)) && n++);
  return n / all > 0.18;
}
function standing(p: Pixels, b: { x: number; y: number; size: number }): string {
  let out = "";
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    const g = ground(p, b, r, c), red = inCheck(p, b, r, c);
    let all = 0, other = 0, light = 0, dark = 0;
    for (let y = 0.2; y < 0.86; y += 0.03) for (let x = 0.2; x < 0.81; x += 0.03) {
      const v = rgb(p, b.x + (c + x) * b.size, b.y + (r + y) * b.size);
      all++;
      if (far(v, g) < 20 || (red && isRed(v))) continue;
      other++;
      const l = 0.3 * v[0] + 0.59 * v[1] + 0.11 * v[2];
      if (l > 185) light++; else if (l < 110) dark++;
    }
    // White pieces have dark lines around and inside them (up to 60%), black ones a few light lines (up to 27%).
    out += other / all < 0.16 ? "." : light > 0.48 * dark ? "w" : "b";
  }
  return out;
}

// ------------------------------------------------------------------ the game
interface Game { chess: Chess; me: "w" | "b"; box?: { x: number; y: number; size: number }; /** Looks in a row that said nothing. */ missed?: number; /** Taken up in the middle, read from the picture; guess: whose turn it is was not sure. */ read?: boolean; guess?: boolean }
const games = new Map<string, Game>();
/** The window of the last look: after "Play" its title is another one. */
let lastWin = "front";
/** What the last look said, for who has to know whether the game goes on. */
export const isOver = (t: string) => /The game is over: tell the user|cannot be followed any more|stopped by the user|rated game against a person|online game against a person/.test(t);
/** An address where chess is played. */
export const CHESS_SITE = /chess/i;
export const forgetGames = () => { games.clear(); playing.clear(); lastWin = "front"; };
/** A new request: a game that goes on is taken up again, one that could not be followed is not. True when one goes on. */
export function gameWaits(ask: string): boolean {
  if (/\b(new|another|fresh|next) (chess )?(game|match|one)\b|\brematch\b|\bstart over\b|\bplay again\b|\bresign\b|\bnouvelle partie\b|\babandonne|(لعبة|مباراة|طرح) (جديدة|أخرى|اخرى)/i.test(ask)) forgetGames();
  for (const [id, g] of games) if ((g.missed ?? 0) >= 3) games.delete(id), playing.delete(id);
  return playing.size > 0;
}
/** What a page says when a game ended without the last move of the board: time, a resignation. */
const ENDED = /[^.\n]{0,40}\b(game over|you (won|lost|win|lose)\b|(won|wins|victory) by|by (resignation|timeout|agreement|abandonment)|on time\b|game aborted|(white|black) (won|wins|is victorious|resigned)|partie termin[ée]e|vous avez (gagn[ée]|perdu))[^.\n]{0,40}|انتهت المباراة|لقد (فزت|خسرت)/i;
/** The position as the picture would show it. */
export const shown = (g: Chess, me: "w" | "b"): string => { const s = g.board().flat().map((p) => p?.color ?? ".").join(""); return me === "w" ? s : [...s].reverse().join(""); };
/** What was played since, one move or two, to come to what is seen. */
export function playedSince(g: Chess, me: "w" | "b", seen: string): string[] | null {
  if (shown(g, me) === seen) return [];
  const off = () => { const s = shown(g, me); let n = 0; for (let i = 0; i < 64; i++) if (s[i] !== seen[i]) n++; return n; };
  const step = (depth: number): string[] | null => {
    for (const m of g.moves({ verbose: true }).filter((x) => !x.promotion || x.promotion === "q")) {
      g.move(m.san);
      try {
        const left = off();
        if (!left) return [m.san];
        // One move changes four squares at most.
        const more = depth > 1 && left <= 4 ? step(depth - 1) : null;
        if (more) return [m.san, ...more];
      } finally { g.undo(); }
    }
    return null;
  };
  return step(1) ?? step(2);
}
/** Their last move was read wrong (a piece that slides to b5 was seen on b6): the one they really played. The game is put right. */
export function corrected(g: Chess, me: "w" | "b", seen: string): string | null {
  const last = g.turn() === me && g.history({ verbose: true }).at(-1);
  if (!last || last.color === me) return null;
  g.undo();
  const fit = g.moves({ verbose: true }).filter((m) => (!m.promotion || m.promotion === "q") && m.san !== last.san && (g.move(m.san), shown(g, me) === seen || (g.undo(), false)) && g.undo());
  g.move(fit[0]?.san ?? last.san);
  return fit[0]?.san ?? null;
}
/** One square is read wrong (a hint, an arrow, a check in red): the one move, or none, that all the other squares agree with. */
export function nearly(g: Chess, me: "w" | "b", seen: string): string[] | null {
  const off = () => { const s = shown(g, me); let n = 0; for (let i = 0; i < 64; i++) if (s[i] !== seen[i]) n++; return n; };
  if (off() === 1) return [];
  const one = (l: Array<{ l: string[]; n: number }>) => { l.sort((a, b) => a.n - b.n); return l[0]?.n === 1 && (l[1]?.n ?? 9) > 1 ? l[0].l : null; }, first: Array<{ l: string[]; n: number }> = [], second: typeof first = [];
  for (const m of g.moves({ verbose: true }).filter((x) => !x.promotion || x.promotion === "q")) {
    g.move(m.san);
    const n = off();
    first.push({ l: [m.san], n });
    if (n <= 5) for (const k of g.moves({ verbose: true }).filter((x) => !x.promotion || x.promotion === "q")) { g.move(k.san); second.push({ l: [m.san, k.san], n: off() }); g.undo(); }
    g.undo();
  }
  return one(first) ?? one(second);
}
/** Several squares are read wrong: a move changes two squares or more, so the true one is ahead of every other, and of no move at all, by two. */
export function closest(g: Chess, me: "w" | "b", seen: string): string[] | null {
  const off = () => { const s = shown(g, me); let n = 0; for (let i = 0; i < 64; i++) if (s[i] !== seen[i]) n++; return n; };
  const l: Array<{ l: string[]; n: number }> = [{ l: [], n: off() }];
  for (const m of g.moves({ verbose: true }).filter((x) => !x.promotion || x.promotion === "q")) { g.move(m.san); l.push({ l: [m.san], n: off() }); g.undo(); }
  l.sort((a, b) => a.n - b.n);
  return l[0].n <= 5 && (l[1]?.n ?? 99) - l[0].n >= 2 ? l[0].l : null;
}
/** A piece was taken for another one, so its move looks impossible: it stands where it is seen now, and how it went tells what it is. The game after it. */
export function moved(g: Chess, me: "w" | "b", seen: string): { chess: Chess; what: string } | null {
  const they = me === "w" ? "b" : "w", l = me === "w" ? [...seen] : [...seen].reverse(), was = g.board().flat(), name = (i: number) => `${"abcdefgh"[i % 8]}${8 - (i >> 3)}` as Square;
  const gone = l.flatMap((x, i) => (was[i]?.color === they && x === "." ? [i] : [])), came = l.flatMap((x, i) => (was[i]?.color !== they && x === they ? [i] : [])), odd = l.filter((x, i) => (was[i]?.color === me && x === ".") || (!was[i] && x === me)).length;
  if (gone.length !== 1 || came.length !== 1 || odd > 1 || was[came[0]]?.type === "k") return null;
  const [a, b] = [gone[0], came[0]], dx = Math.abs((a % 8) - (b % 8)), dy = Math.abs((a >> 3) - (b >> 3)), ahead = ((b >> 3) - (a >> 3)) * (they === "w" ? -1 : 1), takes = Boolean(was[b]), type = was[a]!.type;
  const can: Record<string, boolean> = { n: dx * dy === 2, b: dx === dy, r: !dx || !dy, q: dx === dy || !dx || !dy, k: dx < 2 && dy < 2, p: takes ? dx === 1 && ahead === 1 : !dx && (ahead === 1 || (ahead === 2 && (a >> 3) === (they === "w" ? 6 : 1))) };
  let is = can[type] || type === "k" ? type : can.n ? "n" : can.b ? "b" : can.r ? "r" : "";
  if (!is) return null;
  if (is === "p" && (b >> 3) % 7 === 0) is = "q";
  const next = new Chess(g.fen());
  next.remove(name(a)); next.remove(name(b));
  if (!next.put({ type: is as Move["piece"], color: they }, name(b))) return null;
  const f = next.fen().split(" ");
  f[1] = me; f[3] = "-"; f[4] = "0"; f[5] = String(g.moveNumber() + (me === "w" ? 1 : 0));
  try { const chess = new Chess(f.join(" ")); return chess.isAttacked(chess.findPiece({ type: "k", color: they })[0], me) ? null : { chess, what: `${name(a)}-${name(b)}` }; } catch { return null; }
}
/** Three moves were played while nobody looked (the user stopped it, and went on alone for a while). */
export function playedLong(g: Chess, me: "w" | "b", seen: string): string[] | null {
  for (const m of g.moves({ verbose: true }).filter((x) => !x.promotion || x.promotion === "q")) {
    g.move(m.san);
    try { const l = playedSince(g, me, seen); if (l) return [m.san, ...l]; } finally { g.undo(); }
  }
  return null;
}
const START = new Chess();
/** A game that begins: from which side, and whether white has played already. */
function fresh(seen: string): Game | null {
  for (const me of ["w", "b"] as const) {
    const chess = new Chess(), l = playedSince(START, me, seen);
    if (!l || l.length > 1) continue;
    l.forEach((m) => chess.move(m));
    return { chess, me };
  }
  return null;
}
/** "1. e4 e5 2. Nf3", as sites write the moves. */
export function fromMoves(text: string): Chess | null {
  const g = new Chess(), l = text.replace(/\{[^}]*\}|\([^)]*\)|\$\d+/g, " ").replace(/\d+\s*\.+/g, " ").replace(/[♔♚]/g, "K").replace(/[♕♛]/g, "Q").replace(/[♖♜]/g, "R").replace(/[♗♝]/g, "B").replace(/[♘♞]/g, "N").split(/[\s,;|]+/).filter((x) => /^([KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=?[QRBN])?|O-O(-O)?|0-0(-0)?)[+#!?]*$/.test(x));
  try { for (const m of l) g.move(m.replace(/0/g, "O").replace(/[!?]+$/, "")); } catch { return null; }
  return l.length ? g : null;
}
const draw = (g: Chess, me: "w" | "b") => {
  const rows = g.board().map((r, i) => `${8 - i} ${r.map((p) => (p ? (p.color === "w" ? p.type.toUpperCase() : p.type) : ".")).join(" ")}`);
  return me === "w" ? [...rows, "  a b c d e f g h"].join("\n") : [...rows.reverse().map((r) => `${r[0]} ${r.slice(2).split(" ").reverse().join(" ")}`), "  h g f e d c b a"].join("\n");
};
const over = (g: Chess, me: "w" | "b") => (g.isCheckmate() ? `CHECKMATE: ${g.turn() === me ? "you lost" : "you won"}` : g.isStalemate() ? "Stalemate: a draw" : g.isThreefoldRepetition() ? "The same position three times: a draw" : g.isDraw() ? "A draw" : "");
/** A live game with a person that counts: help is cheating there. */
const COUNTS = /\brated\b|\bclass[ée]e?\b|مصنف/i, NOT_COUNTS = /\b(unrated|casual|amicale|computer|ordinateur|stockfish|bots?|engine|level \d|niveau \d)\b|الكمبيوتر|الحاسوب/i;
const wait = (ms: number, signal?: AbortSignal) => new Promise<void>((ok) => { const t = setTimeout(ok, ms); signal?.addEventListener("abort", () => (clearTimeout(t), ok()), { once: true }); });

/** The boards that were in front already in this call: the first look puts the board there. */
const seenOnce = new Set<string>();
/** Asks the model of the conversation for one move. */
export const picks = new AsyncLocalStorage<(prompt: string) => Promise<{ move?: unknown } | null>>();
export async function chess(a: Record<string, any>, signal?: AbortSignal, say: (t: string) => void = () => {}): Promise<ToolOutput> {
  if (/person|human|online|rated|friend online/i.test(String(a.against ?? ""))) return { text: "ERROR: not done: moves from a program in an online game against a person are cheating on every chess site, and the account is closed for it. Offer to play against the computer of the site." };
  const win = await aim(String(a.window ?? ""), "PLAY CHESS", "It looks at the board and moves the pieces with the mouse.", signal, lastWin);
  if (typeof win === "string") return { text: win };
  lastWin = win.id;
  seenOnce.delete(win.id);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih-chess-")), back = stepAside();
  try {
    const old = games.get(win.id);
    if (!old || a.moves) {
      const [r] = await onPc({ window: win.id, program: win.program, steps: [{ do: "read" }] }, signal), text = `${r?.title ?? ""} ${(r?.elements ?? []).filter((e) => !e.off).map((e) => e.name).join(" ").slice(0, 60_000)}`;
      if (COUNTS.test(text) && !NOT_COUNTS.test(text)) return { text: "ERROR: not done: this is a rated game against a person. Moves from a program are cheating there, and the account is closed for it. Offer to play against the computer of the site." };
    }
    let text = await turn(win, dir, a, signal, say);
    // The game goes on here: at each move the model is asked one short question. Sent through the whole conversation, it would read all of it again each time.
    const pick = picks.getStore();
    for (let n = 0; pick && n < 300 && !signal?.aborted && !/^ERROR/.test(text) && !isOver(text); n++) {
      let move = "";
      if (/YOUR TURN/.test(text)) {
        say("Chess: choosing my move…");
        const now = games.get(win.id)!.chess, said = String((await pick(`You play chess. The board now, after the last move:\n${text.replace(/ Choose one and call chess[^\n]*/, "")}\n\nWhich move do you play? Answer with JSON: {"move": "..."}, one move as written above.`).catch(() => null))?.move ?? "").trim();
        move = now.moves().find((m) => m.replace(/[+#]$/, "") === said.replace(/^\d+\s*\.+\s*/, "").replace(/[+#!?]+$/, "")) ?? "";
        // It said none: the conversation goes on with it as usual.
        if (!move) break;
      }
      text = await turn(win, dir, { ...a, moves: undefined, move }, signal, say);
    }
    return { text: signal?.aborted ? "ERROR: stopped by the user" : text };
  } catch (e: any) {
    return { text: `ERROR: ${signal?.aborted ? "stopped by the user" : String(e?.message ?? e).slice(0, 400)}` };
  } finally {
    back();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
async function turn(win: Win, dir: string, a: Record<string, any>, signal: AbortSignal | undefined, say: (t: string) => void): Promise<string> {
  let corner = { x: 0, y: 0 };
  const file = path.join(dir, "board.png");
  let picture: Pixels | null = null, held = 0;
  /** The user came back to the window of Nabih (to read, to press Stop): the game waits, or the board would be put in front again at once. */
  const waitForUser = async () => {
    const from = Date.now(), inNabih = () => Boolean((globalThis as any).nabihDesk?.inFront?.());
    if (!seenOnce.has(win.id) || !inNabih()) return;
    say("Chess: waiting. Go back to the board and I play on.");
    while (inNabih() && !signal?.aborted) await wait(200, signal);
    held += Date.now() - from;
  };
  const grab = async (g?: Game): Promise<Seen | null> => {
    await waitForUser();
    const [r] = (await onPc({ window: win.id, program: win.program, steps: [{ do: "grab", file }] }, signal)) as Array<{ ok: boolean; why?: string; x?: number; y?: number }>;
    if (!r?.ok) throw new Error(r?.why || "the window could not be seen");
    seenOnce.add(win.id);
    corner = { x: r.x ?? 0, y: r.y ?? 0 };
    const { createCanvas, loadImage } = await import("@napi-rs/canvas"), i = await loadImage(fs.readFileSync(file)), c = createCanvas(i.width, i.height), t = c.getContext("2d");
    t.drawImage(i, 0, 0);
    picture = { width: i.width, height: i.height, data: t.getImageData(0, 0, i.width, i.height).data };
    const b = findBoard(picture, g?.box);
    if (g && b) g.box = { x: b.x, y: b.y, size: b.size };
    return b;
  };
  /** Until the picture says a position that can be: a piece on its way is on no square. */
  const settle = async (g: Game, ms: number, enough: (l: string[]) => boolean, stuck?: (b: Seen | null, same: number) => Promise<boolean>): Promise<string[] | null> => {
    const until = Date.now() + ms, held0 = held;
    let last: string[] | null = null, same = 0, before = "";
    /** What they played is believed when its two squares are lit, or when it stands still: a piece that slides is seen on the squares between. */
    const stands = (l: string[], b: Seen | null) => {
      if (!b || !picture || !l.length || (g.chess.turn() === g.me) === (l.length % 2 === 1)) return true;
      const t = new Chess(g.chess.fen()), m = l.map((x) => t.move(x)).at(-1)!, at = (s: string) => { const i = (8 - Number(s[1])) * 8 + s.charCodeAt(0) - 97; return g.me === "w" ? i : 63 - i; }, lit = litSquares(picture, b);
      return lit.length === 2 && lit.includes(at(m.from)) && lit.includes(at(m.to)) ? true : same >= (lit.length === 2 ? 4 : 2);
    };
    do {
      const b = await grab(g);
      last = b ? playedSince(g.chess, g.me, b.squares) : null;
      same = b && b.squares === before ? same + 1 : 0;
      before = b?.squares ?? "";
      // The same picture again and again: nothing is on its way, one square is only read wrong.
      if (!last && same >= 3) last = nearly(g.chess, g.me, before);
      if (stuck && same >= 7 && !last) last = closest(g.chess, g.me, before);
      const sure = !last || stands(last, b);
      if (last && enough(last) && sure) return last;
      if (stuck && (await stuck(last ? null : b, same))) return null;
      await wait(last && !sure ? 60 : 150, signal);
    } while (Date.now() - (held - held0) < until && !signal?.aborted);
    return last;
  };
  let g = games.get(win.id);
  const begun = Boolean(g && (g.read || g.chess.history().length));
  const words = async () => { const [r] = await onPc({ window: win.id, program: win.program, steps: [{ do: "read" }] }, signal); return (r?.elements ?? []).map((e) => e.name).filter(Boolean); };
  /** A game that goes on is never given up for one bad look, and never begun anew by itself. */
  const lost = async (why: string): Promise<string> => {
    const end = ENDED.exec((await words().catch(() => [])).join("\n"))?.[0].trim();
    if (end) return games.delete(win.id), playing.delete(win.id), `The window says: "${end}". The game is over: tell the user.`;
    g!.missed = (g!.missed ?? 0) + 1;
    return g!.missed >= 3 ? `ERROR: ${why}. This game cannot be followed any more: tell the user in one sentence, and do not start another game.` : `ERROR: ${why}. The game still goes on. Call chess again without move. If something lies over the board, close it first (Close, OK). Click nothing else and start no other game.`;
  };
  let seen = await grab(g);
  for (let n = 0; !seen && begun && n < 4 && !signal?.aborted; n++) await wait(500, signal), (seen = await grab(g));
  if (!seen && begun) return lost("the board is not seen now");
  if (!seen) return "ERROR: no chess board is seen in this window. It must be whole on the screen, in two plain colours. If no game is open: browser_open https://www.chess.com/play/computer, start a game there with control_windows, then call chess again. If a page of chess is open already, do not open it again: read it with control_windows, close what lies over the board, click what starts the game, then call chess again.";
  const news: string[] = [], take = (l: string[]) => { for (const m of l) { const who = g!.chess.turn() === g!.me ? "you" : "they"; g!.chess.move(m); news.push(`${who} played ${m}`); } g!.missed = 0; if (l.length) g!.guess = false; if (g!.read || g!.chess.history().length) playing.add(win.id); };
  let since = g ? playedSince(g.chess, g.me, seen.squares) : null;
  // Seen in the middle of its way the last time: put right, before anything else is thought of.
  if (g && since?.length !== 0) { const was = g.chess.history().at(-1), m = corrected(g.chess, g.me, seen.squares); if (m) (since = []), news.push(`they played ${m}, not ${was}`); }
  if (g && !since) since = (await settle(g, 2500, () => true)) ?? playedLong(g.chess, g.me, seen.squares);
  if (!g || !since) {
    const next = fresh(seen.squares) ?? undefined, old = g;
    g = next;
    // The beginning of a game: here it is sure what stands where, so the pieces of this site are learned.
    if (g && picture) { const l = g.chess.board().flat().map((p) => (p ? (p.color === "w" ? p.type.toUpperCase() : p.type) : ".")); learnPieces(picture, seen, (g.me === "w" ? l : l.reverse()).join("")); }
    // A game in the middle: read from the picture, which piece on which square.
    if (!g && !a.moves && picture) {
      let now: Seen | null = seen;
      for (let n = 0; n < 4 && !g && !signal?.aborted; n++) {
        const r = now && (await readPosition(picture, now));
        if (r) { g = { chess: new Chess(r.fen), me: r.me, read: true, guess: true }; seen = now!; news.push("This game was taken up as it stands"); } else await wait(500, signal), (now = await grab());
      }
    }
    if (!g) {
      const chess = fromMoves(a.moves ? String(a.moves) : (await words().catch(() => [])).join(" ")), me = (["w", "b"] as const).find((m) => chess && shown(chess, m) === seen!.squares);
      if (chess && me) g = { chess, me };
      else if (old && begun) return (g = old), lost("the pieces do not stand as the last move left them");
      else if (a.moves) return "ERROR: these moves do not lead to the board that is seen. Read the whole list of moves of the window again (from move 1), and give it as it is.";
    }
    if (!g) return "ERROR: this game did not begin with Nabih, so the picture alone does not tell which piece is which. Read the window with control_windows, take its list of moves from move 1, and call chess again with moves = that list. Click nothing in the game.";
    g.box = { x: seen.x, y: seen.y, size: seen.size };
    games.set(win.id, g);
    if (g.read || g.chess.history().length) playing.add(win.id); else playing.delete(win.id);
  } else take(since);
  const now = g, me = g.me;
  const theirs = async () => {
    if (over(now.chess, me) || now.chess.turn() === me) return;
    say("Chess: waiting for the other side…");
    const from = Date.now(), most = Math.min(180, Math.max(5, Number(a.seconds) || 60)) * 1000;
    const l = await settle(now, most, (x) => x.length === 1, async (b, same) => {
      // The board is as it was thought, and the last move lit on it is theirs: it is not them who must play.
      if (!b && same >= 3 && picture && now.box && lastMover(picture, { ...now.box, squares: shown(now.chess, me) }) === (me === "w" ? "b" : "w")) return turnTo(me) && (now.read = true);
      // Nothing changed, and whose turn it is was only a guess: the last move is lit on the board, else a computer does not think this long.
      if (now.guess && !b) return same >= 4 && Date.now() - from > Math.min(most * 0.8, 12_000) ? turnTo(me) : false;
      // The board stands still and is another one than after any move: they played, and it is taken as it stands now.
      if (!b || same < 9 || !picture) return false;
      const r = await readPosition(picture, b, me), m = r?.sure ? { chess: new Chess(r.fen), what: "" } : moved(now.chess, me, b.squares);
      if (!m) return false;
      now.chess = m.chess; now.read = true; now.guess = false; now.missed = 0; playing.add(win.id);
      news.push(`they played${m.what ? ` ${m.what}` : ", the board is taken as it stands now"}`);
      return true;
    });
    if (l?.length) take(l);
    if (now.chess.turn() === me && !over(now.chess, me)) say("Chess: they played. Choosing my move…");
  };
  /** Whose turn it is was only a guess: the other one, then. */
  const turnTo = (c: "w" | "b"): boolean => { const f = now.chess.fen().split(" "); f[1] = c; f[3] = "-"; now.guess = false; try { now.chess = new Chess(f.join(" ")); return true; } catch { return false; } };
  await theirs();
  const move = String(a.move ?? "").trim();
  if (move && now.chess.turn() === me && !over(now.chess, me)) {
    const plain = move.replace(/^\d+\s*\.+\s*/, "").replace(/0/g, "O").replace(/[+#!?]+$/, ""), all = now.chess.moves({ verbose: true }), uci = plain.toLowerCase().replace(/[-\s]|to/g, "");
    const m = all.find((x) => x.san.replace(/[+#]$/, "") === plain && (!x.promotion || x.promotion === "q")) ?? all.find((x) => x.from + x.to === uci.slice(0, 4) && /^[a-h][1-8][a-h][1-8]q?$/.test(uci));
    if (!m) return `ERROR: ${move} cannot be played now, nothing was moved.\n${tell(now, news)}`;
    await waitForUser();
    say(`Chess: ${m.san}`);
    const l = await put(now, m, corner, win, settle, signal);
    if (!l && now.guess && !signal?.aborted && turnTo(me === "w" ? "b" : "w")) { await theirs(); return now.chess.turn() === me ? tell(now, news) : lost(`${m.san} was not taken by the board`); }
    if (!l && (now.read || now.chess.history().length)) return signal?.aborted ? "ERROR: stopped by the user" : lost(`${m.san} was not taken by the board`);
    if (!l) return `ERROR: ${m.san} was not taken by the board: it still shows the position before. Most often the game has not begun yet: read the window with control_windows and click what starts it (Choose, Start, Play; often two, one after the other), then call chess again. Or a question is on top (close it). Do not open the site again.`;
    take(l);
    await theirs();
  }
  if (over(now.chess, me)) games.delete(win.id), playing.delete(win.id);
  return tell(now, news);
}
/** The piece is put there by two clicks; when the board does not take them, it is carried. */
async function put(g: Game, m: Move, corner: { x: number; y: number }, win: Win, settle: (g: Game, ms: number, enough: (l: string[]) => boolean) => Promise<string[] | null>, signal?: AbortSignal): Promise<string[] | null> {
  const b = g.box!, spot = (s: Square) => { let c = s.charCodeAt(0) - 97, r = 8 - Number(s[1]); if (g.me === "b") (c = 7 - c), (r = 7 - r); return { x: Math.round(corner.x + b.x + (c + 0.5) * b.size), y: Math.round(corner.y + b.y + (r + 0.5) * b.size) }; };
  const rest = { x: Math.round(corner.x + b.x + 8 * b.size + 12), y: Math.round(corner.y + b.y + 4 * b.size) };
  for (const carry of [false, true]) {
    // A pawn that arrives asks for its new piece: the queen is offered on the same square.
    const at = [spot(m.from), spot(m.to)], [r] = await onPc({ window: win.id, program: win.program, steps: [{ do: "spots", at, carry, ...(m.promotion ? {} : { rest }) }, ...(m.promotion ? [{ do: "wait", ms: 450 }, { do: "spots", at: [at[1]], rest }] : [])] }, signal);
    if (!r?.ok) throw new Error(r?.why || "the piece could not be moved");
    const l = await settle(g, 3500, (x) => x[0] === m.san);
    if (l?.[0] === m.san) return l;
    if (signal?.aborted || !l) return null;
  }
  return null;
}
function tell(g: Game, news: string[]): string {
  const end = over(g.chess, g.me), mine = g.chess.turn() === g.me, side = g.me === "w" ? "white" : "black";
  const head = `${news.length ? `${news.join(", ")}.\n` : ""}You are ${side} (capital letters = white). Move ${g.chess.moveNumber()}.\n${draw(g.chess, g.me)}\n`;
  if (end) return `${head}${end}. The game is over: tell the user.`;
  if (!mine) return `${head}The other side has not played yet. Call chess again without move to wait for it.`;
  const l = toChoose(goodMoves(g.chess.fen(), 600, g.chess.history({ verbose: true }).map((m) => m.before))), say = (s: number) => (s > MATE - 500 ? "wins by checkmate" : s < 500 - MATE ? "is mated later" : `${s >= 0 ? "+" : ""}${(s / 100).toFixed(1)}`);
  return `${head}${g.chess.isCheck() ? "You are in CHECK. " : ""}YOUR TURN. ${l.length > 1 ? "The best moves, all as good" : "The best move"}: ${l.map((x) => `${x.san} (${say(x.score)})`).join(", ")}. Choose one and call chess with move = it. The game goes on until it is over: do not stop to ask.`;
}
/** "Play chess", "joue aux échecs", "العب الشطرنج"; not a film or a video about it. */
export const CHESS_RE = /(?<!\p{L})(chess|[ée]checs)(?!\p{L})|شطرنج/iu;
export const chessAsk = (t: string) => CHESS_RE.test(t) && /\b(play|game|move|beat|win|joue[rz]?|partie|gagne[rz]?|coup)\b|لعب|اربح|غلب/i.test(t) && !/\b(video|vid[ée]o|song|tutorial|learn|youtube|film|movie|history|who (is|was)|openings? (explained|list))\b|فيديو|يوتيوب/i.test(t);
/** The last message is about a game on the screen: asked now, or gone on with ("continue") after it was asked. A file that came with it is other work. */
export function goesToChess(asks: Array<{ content?: string; attachments?: unknown[] }>, goesOn: (t: string) => boolean): boolean {
  const last = asks.at(-1), said = String(last?.content ?? "");
  if (!last || last.attachments?.length) return false;
  if (chessAsk(said)) return true;
  const before = asks.slice(0, -1).reverse().find((m) => !goesOn(String(m.content ?? "")));
  return goesOn(said) && chessAsk(String(before?.content ?? ""));
}
