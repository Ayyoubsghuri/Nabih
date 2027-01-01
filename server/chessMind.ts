/**
 * The good moves of a position. The thinking is done by Chal (Naman Thanki, MIT), a small chess engine in C with its own little network,
 * here as WebAssembly: see chess-engine/. It runs on the processor, with nothing to install.
 */
import { ENGINE } from "./chessEngine.ts";

export const MATE = 30_000;
/** One move: where from, where to, the new piece of a pawn ("" if none), and its worth for the side that plays, 100 = one pawn. */
export interface Good { from: string; to: string; promotion: string; score: number }
interface Engine { memory: WebAssembly.Memory; start(mb: number): number; text(): number; position(first: number, halfmove: number): void; think(ms: number, depth: number): number; worth(): number; depth_nodes(): number; without(m: number): void; count(depth: number): number }
let engine: Engine | null = null;
function open(): Engine {
  if (engine) return engine;
  const e = new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(ENGINE, "base64")), { env: { now: () => performance.now(), log: Math.log } }).exports as unknown as Engine;
  if (!e.start(32)) throw new Error("the chess engine did not start");
  return (engine = e);
}
const nameOf = (s: number) => `${"abcdefgh"[s & 7]}${(s >> 3) + 1}`;
function place(e: Engine, fen: string, first: boolean) {
  const at = e.text(), b = new TextEncoder().encode(fen), m = new Uint8Array(e.memory.buffer);
  if (b.length > 200) throw new Error("not a position");
  m.set(b, at); m[at + b.length] = 0;
  e.position(first ? 1 : 0, Number(fen.split(" ")[4]) || 0);
}
/**
 * The best moves, the best one first. before: the positions of the game so far, for a side that wins does not come back to one of them.
 * The first move gets most of the time; the others are only there to choose from.
 */
export function think(fen: string, ms: number, before: string[] = [], most = 3, legal = 256): Good[] {
  const e = open(), out: Good[] = [];
  [...before.slice(-300), fen].forEach((f, i) => place(e, f, !i));
  most = Math.min(most, legal);
  if (most < 2) ms = Math.min(ms, 50);
  const part = most > 1 ? ms / (1 + 0.5 * (most - 1)) : ms;
  for (let n = 0; n < most; n++) {
    const m = e.think(Math.max(5, Math.round(n ? part / 2 : part)), 60);
    if (!m) break;
    out.push({ from: nameOf(m & 63), to: nameOf((m >> 6) & 63), promotion: ["", "", "", "", "n", "b", "r", "q"][m >> 12] ?? "", score: e.worth() });
    e.without(m);
  }
  return out;
}
/** How many lines of play there are to this depth: to check the rules. */
export function lines(fen: string, depth: number): number { const e = open(); place(e, fen, true); return e.count(depth); }
