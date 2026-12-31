/**
 * The good moves of a position, looked at a few moves ahead. Own code on plain numbers: chess.js knows the rules but is made for one move at a
 * time, not for a million of them. Squares are 0 to 127, sixteen to a row, a8 first: those with the bit 8 lie outside the board.
 */
const VALUE = [0, 100, 320, 330, 500, 900, 0], LETTERS = ".pnbrqk";
/** Where a piece stands well, from the side of white, a8 first. */
const table = (s: string) => Int16Array.from(s.split(" ").map(Number));
const PLACE = [new Int16Array(64),
  table("0 0 0 0 0 0 0 0 50 50 50 50 50 50 50 50 10 10 20 30 30 20 10 10 5 5 10 25 25 10 5 5 0 0 0 20 20 0 0 0 5 -5 -10 0 0 -10 -5 5 5 10 10 -20 -20 10 10 5 0 0 0 0 0 0 0 0"),
  table("-50 -40 -30 -30 -30 -30 -40 -50 -40 -20 0 0 0 0 -20 -40 -30 0 10 15 15 10 0 -30 -30 5 15 20 20 15 5 -30 -30 0 15 20 20 15 0 -30 -30 5 10 15 15 10 5 -30 -40 -20 0 5 5 0 -20 -40 -50 -40 -30 -30 -30 -30 -40 -50"),
  table("-20 -10 -10 -10 -10 -10 -10 -20 -10 0 0 0 0 0 0 -10 -10 0 5 10 10 5 0 -10 -10 5 5 10 10 5 5 -10 -10 0 10 10 10 10 0 -10 -10 10 10 10 10 10 10 -10 -10 5 0 0 0 0 5 -10 -20 -10 -10 -10 -10 -10 -10 -20"),
  table("0 0 0 0 0 0 0 0 5 10 10 10 10 10 10 5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 -5 0 0 0 0 0 0 -5 0 0 0 5 5 0 0 0"),
  table("-20 -10 -10 -5 -5 -10 -10 -20 -10 0 0 0 0 0 0 -10 -10 0 5 5 5 5 0 -10 -5 0 5 5 5 5 0 -5 0 0 5 5 5 5 0 -5 -10 5 5 5 5 5 0 -10 -10 0 5 0 0 0 0 -10 -20 -10 -10 -5 -5 -10 -10 -20"),
  table("-30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -30 -40 -40 -50 -50 -40 -40 -30 -20 -30 -30 -40 -40 -30 -30 -20 -10 -20 -20 -20 -20 -20 -20 -10 20 20 0 0 0 0 20 20 20 30 10 0 0 10 30 20")];
const KING_LATE = Int16Array.from({ length: 64 }, (_, i) => 30 - 12 * (Math.abs((i % 8) - 3.5) + Math.abs((i >> 3) - 3.5) - 1));
/** For a piece (-6 to 6, black below 0) on a square: what it is worth to white. */
const POINTS = new Int32Array(13 * 128);
for (let p = 1; p <= 5; p++) for (let s = 0; s < 128; s++) if (!(s & 8)) { POINTS[(p + 6) * 128 + s] = VALUE[p] + PLACE[p][(s >> 4) * 8 + (s & 7)]; POINTS[(6 - p) * 128 + s] = -VALUE[p] - PLACE[p][(7 - (s >> 4)) * 8 + (s & 7)]; }
const KNIGHT = [-33, -31, -18, -14, 14, 18, 31, 33], DIAGONAL = [-17, -15, 15, 17], STRAIGHT = [-16, -1, 1, 16], ALL = [...DIAGONAL, ...STRAIGHT];
let seed = 20260101;
const chance = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; };
const KEY1 = Int32Array.from({ length: 13 * 128 + 200 }, chance), KEY2 = Int32Array.from({ length: 13 * 128 + 200 }, chance), OTHER = 13 * 128, CASTLE = OTHER + 1, PASS = OTHER + 20;
/** What stays of the right to castle when something leaves or takes this square. */
const KEEPS = new Uint8Array(128).fill(15);
KEEPS[0x74] = 12; KEEPS[0x77] = 14; KEEPS[0x70] = 13; KEEPS[0x04] = 3; KEEPS[0x07] = 11; KEEPS[0x00] = 7;
export const MATE = 100_000;
const SIZE = 1 << 18, seenKey = new Int32Array(SIZE), seenMove = new Int32Array(SIZE), seenScore = new Int32Array(SIZE), seenHow = new Int16Array(SIZE); // how: depth * 4 + (1 exact, 2 at least, 3 at most)

/** A move is one number: from, to, the new piece of a pawn, and whether it is one that takes in passing. */
const move = (a: number, b: number, promo = 0, passing = 0) => a | (b << 7) | (promo << 14) | (passing << 17);

export class Mind {
  b = new Int8Array(128);
  side = 1; castle = 0; pass = 0; k1 = 0; k2 = 0;
  /** Without the kings, for white; and what is left beside pawns. */
  sum = 0; heavy = 0;
  kings = [0, 0];
  private old: number[] = [];
  private path: number[] = [];
  private killer = new Int32Array(256);
  private history = new Int32Array(13 * 128);
  private until = 0;
  nodes = 0;

  constructor(fen: string, before: string[] = []) {
    this.path = before.map((f) => new Mind(f).k1);
    const [rows, side, castle, pass] = fen.split(" ");
    rows.split("/").forEach((r, y) => { let x = 0; for (const c of r) if (/\d/.test(c)) x += Number(c); else this.put(y * 16 + x++, LETTERS.indexOf(c.toLowerCase()) * (c === c.toLowerCase() ? -1 : 1)); });
    this.side = side === "w" ? 1 : -1;
    for (const c of castle) this.castle |= ({ K: 1, Q: 2, k: 4, q: 8 } as Record<string, number>)[c] ?? 0;
    if (pass && pass !== "-") this.pass = (8 - Number(pass[1])) * 16 + pass.charCodeAt(0) - 97;
    if (this.side < 0) this.turn(OTHER);
    this.turn(CASTLE + this.castle); this.turn(PASS + this.pass);
  }
  private turn(i: number) { this.k1 ^= KEY1[i]; this.k2 ^= KEY2[i]; }
  private put(s: number, p: number) {
    this.b[s] = p; this.turn((p + 6) * 128 + s);
    if (p === 6 || p === -6) this.kings[p > 0 ? 0 : 1] = s;
    else { this.sum += POINTS[(p + 6) * 128 + s]; const t = p < 0 ? -p : p; if (t > 1) this.heavy += VALUE[t]; }
  }
  private take(s: number) {
    const p = this.b[s]; this.b[s] = 0; this.turn((p + 6) * 128 + s);
    if (p !== 6 && p !== -6) { this.sum -= POINTS[(p + 6) * 128 + s]; const t = p < 0 ? -p : p; if (t > 1) this.heavy -= VALUE[t]; }
  }
  /** Is this square attacked by that side? */
  attacked(s: number, by: number): boolean {
    const b = this.b, back = by > 0 ? 16 : -16;
    for (const d of [back - 1, back + 1]) if (!((s + d) & 0x88) && b[s + d] === by) return true;
    for (let i = 0; i < 8; i++) { const t = s + KNIGHT[i]; if (!(t & 0x88) && b[t] === 2 * by) return true; }
    for (let i = 0; i < 8; i++) {
      const d = ALL[i], line = i < 4 ? 3 : 4;
      for (let t = s + d, n = 0; !(t & 0x88); t += d, n++) { const p = b[t] * by; if (!p) continue; if (p === line || p === 5 || (p === 6 && !n)) return true; break; }
    }
    return false;
  }
  check(side = this.side) { return this.attacked(this.kings[side > 0 ? 0 : 1], -side); }
  /** Every move of the pieces; whether the king is safe after it is seen when it is made. loud: only what takes, and a new queen. */
  moves(loud = false): number[] {
    const out: number[] = [], { b, side } = this;
    for (let s = 0; s < 120; s++) {
      if (s & 8) { s += 7; continue; }
      const p = b[s] * side;
      if (p <= 0) continue;
      if (p === 1) {
        const up = -16 * side, last = side > 0 ? 0 : 7, add = (t: number, takes: boolean) => { if (t >> 4 === last) { out.push(move(s, t, 5)); if (!loud) out.push(move(s, t, 4), move(s, t, 3), move(s, t, 2)); } else if (takes || !loud) out.push(move(s, t)); };
        if (!b[s + up]) { add(s + up, false); if (!loud && s >> 4 === (side > 0 ? 6 : 1) && !b[s + 2 * up]) out.push(move(s, s + 2 * up)); }
        for (const t of [s + up - 1, s + up + 1]) if (!(t & 0x88)) { if (b[t] * side < 0) add(t, true); else if (t === this.pass && this.pass && (t >> 4) === (side > 0 ? 2 : 5)) out.push(move(s, t, 0, 1)); }
        continue;
      }
      const dirs = p === 2 ? KNIGHT : p === 3 ? DIAGONAL : p === 4 ? STRAIGHT : ALL, far = p > 2 && p < 6;
      for (const d of dirs) for (let t = s + d; !(t & 0x88); t += d) { const q = b[t] * side; if (q > 0) break; if (q || !loud) out.push(move(s, t)); if (q || !far) break; }
      if (p === 6 && !loud) {
        const [short, long] = side > 0 ? [1, 2] : [4, 8], home = side > 0 ? 0x74 : 0x04;
        if (s === home && this.castle & (short | long) && !this.attacked(s, -side)) {
          if (this.castle & short && b[s + 3] === 4 * side && !b[s + 1] && !b[s + 2] && !this.attacked(s + 1, -side)) out.push(move(s, s + 2));
          if (this.castle & long && b[s - 4] === 4 * side && !b[s - 1] && !b[s - 2] && !b[s - 3] && !this.attacked(s - 1, -side)) out.push(move(s, s - 2));
        }
      }
    }
    return out;
  }
  /** False: the king would stand in check, and nothing is changed. */
  make(m: number): boolean {
    const a = m & 127, t = (m >> 7) & 127, promo = (m >> 14) & 7, passing = m >> 17, { side } = this, p = this.b[a], hit = passing ? t + 16 * side : t, gone = this.b[hit];
    this.old.push(m, gone, this.castle, this.pass, this.k1, this.k2, this.sum, this.heavy);
    this.path.push(this.k1);
    if (gone) this.take(hit);
    this.take(a); this.put(t, promo ? promo * side : p);
    if (p === 6 * side && (t - a === 2 || a - t === 2)) { const [r, to] = t > a ? [a + 3, a + 1] : [a - 4, a - 1]; this.take(r); this.put(to, 4 * side); }
    this.turn(CASTLE + this.castle); this.turn(PASS + this.pass);
    this.castle &= KEEPS[a] & KEEPS[t];
    this.pass = p === side && (t - a === 32 || a - t === 32) ? (a + t) >> 1 : 0;
    this.turn(CASTLE + this.castle); this.turn(PASS + this.pass); this.turn(OTHER);
    this.side = -side;
    if (this.attacked(this.kings[side > 0 ? 0 : 1], -side)) { this.undo(); return false; }
    return true;
  }
  undo() {
    const o = this.old, heavy = o.pop()!, sum = o.pop()!, k2 = o.pop()!, k1 = o.pop()!;
    this.pass = o.pop()!; this.castle = o.pop()!;
    const gone = o.pop()!, m = o.pop()!, a = m & 127, t = (m >> 7) & 127, side = (this.side = -this.side), b = this.b, p = (m >> 14) & 7 ? side : b[t];
    this.path.pop();
    b[t] = 0; b[a] = p;
    if (gone) b[m >> 17 ? t + 16 * side : t] = gone;
    if (p === 6 * side) { this.kings[side > 0 ? 0 : 1] = a; if (t - a === 2) (b[a + 3] = 4 * side), (b[a + 1] = 0); else if (a - t === 2) (b[a - 4] = 4 * side), (b[a - 1] = 0); }
    this.k1 = k1; this.k2 = k2; this.sum = sum; this.heavy = heavy;
  }
  worth(): number {
    const t = this.heavy < 2600 ? KING_LATE : PLACE[6], [w, k] = this.kings;
    return this.side * (this.sum + t[(w >> 4) * 8 + (w & 7)] - t[(7 - (k >> 4)) * 8 + (k & 7)]);
  }
  private order(l: number[], first: number, ply: number): number[] {
    const { b } = this, note = (m: number) => {
      if (m === first) return 1e9;
      const p = Math.abs(b[m & 127]), q = Math.abs(b[(m >> 7) & 127]) || (m >> 17 ? 1 : 0);
      if (q) return 1e8 + 100 * VALUE[q] - VALUE[p] - p + (((m >> 14) & 7) === 5 ? 1e6 : 0);
      if (((m >> 14) & 7) === 5) return 9e7;
      return m === this.killer[2 * ply] ? 8e7 : m === this.killer[2 * ply + 1] ? 7e7 : this.history[(b[m & 127] + 6) * 128 + ((m >> 7) & 127)];
    };
    const n = l.map(note), at = l.map((_, i) => i).sort((x, y) => n[y] - n[x]);
    return at.map((i) => l[i]);
  }
  private tick() { if ((++this.nodes & 1023) === 0 && Date.now() > this.until) throw LATE; }
  /** Only what takes, until it is calm. */
  private calm(a: number, b: number, ply: number, depth: number): number {
    this.tick();
    const now = this.worth();
    if (now >= b || depth > 8) return now;
    if (now > a) a = now;
    for (const m of this.order(this.moves(true), 0, 0)) {
      // Even with this piece it would stay far below.
      if (now + VALUE[Math.abs(this.b[(m >> 7) & 127])] + ((m >> 14) & 7 ? 900 : 0) + 200 < a) continue;
      if (!this.make(m)) continue;
      const v = -this.calm(-b, -a, ply + 1, depth + 1);
      this.undo();
      if (v >= b) return v;
      if (v > a) a = v;
    }
    return a;
  }
  look(depth: number, a: number, b: number, ply: number, skip = true): number {
    this.tick();
    for (let i = this.path.length - 2; i >= 0; i -= 2) if (this.path[i] === this.k1) return 0;
    if (!this.heavy && !this.sum) return 0;
    const check = this.check();
    if (check) depth++;
    if (depth <= 0 || ply > 60) return this.calm(a, b, ply, 0);
    const i = this.k1 & (SIZE - 1), known = seenKey[i] === this.k2 && seenHow[i] ? seenHow[i] : 0, before = known ? seenMove[i] : 0;
    if (known >> 2 >= depth) {
      const s = seenScore[i], v = s > MATE - 200 ? s - ply : s < 200 - MATE ? s + ply : s, how = known & 3;
      if (how === 1 || (how === 2 && v >= b) || (how === 3 && v <= a)) return v;
    }
    // So good that the other side could play twice: no need to look at each move. Not in an end game, where to move can be the trouble.
    if (skip && !check && depth >= 3 && this.heavy > 1300 && b < MATE - 200 && this.worth() >= b) {
      const { pass, k1, k2 } = this;
      this.path.push(this.k1); this.turn(PASS + pass); this.turn(PASS); this.pass = 0; this.turn(OTHER); this.side = -this.side;
      let v: number;
      try { v = -this.look(depth - 3, -b, 1 - b, ply + 1, false); } finally { this.side = -this.side; this.pass = pass; this.k1 = k1; this.k2 = k2; this.path.pop(); }
      if (v >= b && v < MATE - 200) return v;
    }
    let best = -Infinity, which = 0, n = 0;
    const low = a;
    for (const m of this.order(this.moves(), before, ply)) {
      const loud = this.b[(m >> 7) & 127] !== 0 || m >> 14 !== 0;
      if (!this.make(m)) continue;
      let v: number;
      // The first move is the best one most of the time: the others only have to show that they are not better.
      if (!n++) v = -this.look(depth - 1, -b, -a, ply + 1);
      else {
        const less = depth >= 3 && n > 4 && !loud && !check ? (n > 14 ? 2 : 1) : 0;
        v = -this.look(depth - 1 - less, -a - 1, -a, ply + 1);
        if (v > a && less) v = -this.look(depth - 1, -a - 1, -a, ply + 1);
        if (v > a && v < b) v = -this.look(depth - 1, -b, -a, ply + 1);
      }
      this.undo();
      if (v > best) (best = v), (which = m);
      if (v > a) a = v;
      if (a >= b) {
        if (!loud) { if (this.killer[2 * ply] !== m) (this.killer[2 * ply + 1] = this.killer[2 * ply]), (this.killer[2 * ply] = m); this.history[(this.b[m & 127] + 6) * 128 + ((m >> 7) & 127)] += depth * depth; }
        break;
      }
    }
    if (!n) return check ? ply - MATE : 0;
    seenKey[i] = this.k2; seenMove[i] = which; seenHow[i] = depth * 4 + (best >= b ? 2 : best > low ? 1 : 3);
    seenScore[i] = best > MATE - 200 ? best + ply : best < 200 - MATE ? best - ply : best;
    return best;
  }
  /** From best to worst, deeper and deeper until the time is over. The moves close to the best one have their true score. */
  best(ms: number): Array<{ m: number; score: number; }> & { depth?: number } {
    const start = Date.now();
    this.until = start + ms; this.nodes = 0;
    let root = this.order(this.moves(), 0, 0).filter((m) => this.make(m) && (this.undo(), true)).map((m) => ({ m, score: 0 })), deep = 0;
    for (let depth = 1; depth <= 30 && root.length > 1; depth++) {
      const at = [this.old.length, this.path.length];
      try {
        const done: typeof root = [];
        let best = -Infinity;
        for (const r of root) {
          this.make(r.m);
          const score = -this.look(depth - 1, -MATE, best === -Infinity ? MATE : 61 - best, 1);
          this.undo();
          done.push({ m: r.m, score });
          if (score > best) best = score;
        }
        root = done.sort((p, q) => q.score - p.score);
        deep = depth;
        if (Math.abs(root[0].score) > MATE - 200 || Date.now() - start > ms * 0.6) break;
      } catch (e) {
        if (e !== LATE) throw e;
        while (this.old.length > at[0]) this.undo();
        break;
      }
    }
    return Object.assign(root, { depth: deep });
  }
}
const LATE = new Error("time");
export const nameOf = (s: number) => `${"abcdefgh"[s & 7]}${8 - (s >> 4)}`;
