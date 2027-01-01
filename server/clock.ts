import { AsyncLocalStorage } from "node:async_hooks";

/** Where the seconds of a request go. load: the model comes into memory. windows, excel: the helpers. you: a question waits for the user. */
export type Part = "powerpoint" | "files" | "model" | "load" | "windows" | "excel" | "word" | "tools" | "you" | "rest";
export type Times = Partial<Record<Part, { ms: number; n: number }>>;
interface Span { all: Times; inner: number }
const now = new AsyncLocalStorage<Span>();
const add = (all: Times, part: Part, ms: number, n = 1) => { const t = (all[part] ??= { ms: 0, n: 0 }); t.ms += ms; t.n += n; };

/** A request begins: what is timed in it is added up. */
export const newClock = () => now.enterWith({ all: {}, inner: 0 });
/** A second is counted once: what is timed inside is taken off what is around it. */
export async function timed<R>(part: Part, work: () => Promise<R>): Promise<R> {
  const over = now.getStore();
  if (!over) return work();
  const mine: Span = { all: over.all, inner: 0 }, from = Date.now();
  try {
    return await now.run(mine, work);
  } finally {
    const ms = Date.now() - from;
    over.inner += ms;
    add(over.all, part, Math.max(0, ms - mine.inner));
  }
}
/** The model says how long it took to come into memory: that is not its work. */
export function loaded(ms: number) {
  const s = now.getStore();
  if (!s || !(ms > 300)) return;
  s.inner += ms;
  add(s.all, "load", ms);
}
const NAMES: Array<[Part, string]> = [["load", "loading the AI"], ["model", "AI"], ["excel", "Excel"], ["word", "Word"], ["powerpoint", "PowerPoint"], ["files", "files"], ["windows", "Windows"], ["tools", "tools"], ["you", "waiting for you"], ["rest", "other"]];
const secs = (ms: number) => (ms < 9950 ? `${(ms / 1000).toFixed(1)} s` : ms < 90_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);
/** The time a request took, part by part, as one line: "12 s: AI 8.0 s (3 times), Excel 0.6 s (4 times)". What took no time is left out. */
export function took(whole: number): string | undefined {
  const all = now.getStore()?.all;
  if (!all) return undefined;
  const rest = whole - Object.values(all).reduce((n, v) => n + v.ms, 0), parts: Times = { ...all, rest: { ms: rest, n: 1 } };
  const said = NAMES.filter(([p]) => (parts[p]?.ms ?? 0) >= 100).map(([p, name]) => `${name} ${secs(parts[p]!.ms)}${parts[p]!.n > 1 && p !== "you" ? ` (${parts[p]!.n} times)` : ""}`);
  return `${secs(whole)}${said.length ? `: ${said.join(", ")}` : ""}`;
}
