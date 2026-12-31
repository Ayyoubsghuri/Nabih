/**
 * How much of the user's data the model of a request is given.
 * A model of this computer has a small memory: it gets the beginning of a document, a few rows, the last messages, and
 * asks for the rest. For Claude, ChatGPT and Grok every tool works out its whole result, up to MOST; toolbox.ts gives it
 * to them in parts, because they pay for each word again at each step.
 */
import { AsyncLocalStorage } from "async_hooks";

/** The most characters of one result, whatever the model: about 150 pages. The model then asks for the next part. */
export const MOST = 400_000;

interface Room { api: boolean; /** The tokens of this request, all its calls together. */ used: { read: number; cached: number; wrote: number; calls: number }; /** The lines of each page already given in this request. */ pages: Map<string, Set<string>> }
const room = new AsyncLocalStorage<Room>();
const start = (api: boolean): Room => ({ api, used: { read: 0, cached: 0, wrote: 0, calls: 0 }, pages: new Map() });
/** Said once at the start of a request; it holds until that request is over, for it alone. */
export const modelIsApi = (api: boolean) => room.enterWith(start(api));
/** Runs `f` as part of such a request (the reader of the documents is another process). */
export const inRoom = <T>(api: boolean, f: () => T): T => room.run(start(api), f);
/** The model takes everything. */
export const whole = () => room.getStore()?.api === true;
/** Counts what a call to a provider used. */
export function spend(u?: { read: number; cached: number; wrote: number }) {
  const all = room.getStore()?.used;
  if (all && u && u.read + u.wrote) (all.read += u.read), (all.cached += u.cached), (all.wrote += u.wrote), all.calls++;
}
/** What this request has used so far; undefined for a model of this computer. */
export const spent = () => (room.getStore()?.used.calls ? { ...room.getStore()!.used } : undefined);
/** A limit: `small` for a model of this computer, `large` for Claude, ChatGPT and Grok. */
export const upTo = (small: number, large = MOST) => (whole() ? large : small);
/** A result as it is given: its beginning to a model of this computer, all of it to the others. */
export const given = (text: string, small: number) =>
  !whole() ? text.slice(0, small) : text.length <= MOST ? text : `${text.slice(0, MOST)}\n(cut here: ${MOST} of ${text.length} characters. Ask for the next part, or for less.)`;

/**
 * A page seen again after a click: only its new lines, since a model with room still has the rest above.
 * null = give it whole: first time, another content, or a model of this computer (its old pages are taken away).
 */
export function newLines(page: string, text: string): string | null {
  const before = room.getStore()?.api ? room.getStore()!.pages.get(page) : undefined;
  if (!before) return null;
  const lines = text.split("\n"), fresh = lines.filter((l) => !before.has(l));
  return fresh.length > lines.length / 2 ? null : fresh.join("\n");
}
/** The part of a page that was given: only these lines are known to the model. */
export function pageGiven(page: string, text: string) {
  const r = room.getStore();
  if (r?.api) r.pages.set(page, new Set([...(r.pages.get(page) ?? []), ...text.split("\n")]));
}
