/**
 * The conversations with Claude, ChatGPT and Grok, whole: the files the model read, the pictures it saw, what it made.
 * The page and the terminal only keep what was said. Without this, "make it better" would reach a model that has forgotten
 * its own work. A model of this computer has no room for it and gets the text only.
 * In memory, for the last conversations: after a restart, the text is what remains.
 */
export interface Said { role: string; content: string; thinking?: string; tool_calls?: any[]; tool_name?: string; images?: string[]; /** The tools it fetched with this result. */ loads?: string[] }
interface Kept { /** The requests of the user, and where each one starts in the messages. */ turns: Array<{ ask: string; start: number }>; messages: Said[]; /** The tools it started with. */ tools: string[]; at: number }

const MANY = 10;
const kept = new Map<string, Kept>();
export const forgetKept = () => kept.clear();

/** What came before this request, when the conversation is the one that is kept. `asks` = the earlier requests of the user. */
export function recall(id: string, asks: string[]): Said[] | null {
  const k = kept.get(id);
  if (!k || !asks.length || k.turns.length < asks.length || asks.some((a, i) => a !== k.turns[i].ask)) return null;
  // An answer asked again: what followed the request is left out.
  return k.messages.slice(0, k.turns[asks.length]?.start ?? k.messages.length);
}

/** The tools of this conversation, and whether the provider still has it in its cache (five minutes). */
export const toolsOf = (id: string) => {
  const k = kept.get(id);
  return k ? { tools: k.tools, warm: Date.now() - k.at < 290_000 } : null;
};

/** `messages`: the whole conversation after its instructions. `answer`: what the user was shown, if the model's own last word is missing. */
export function keepTalk(id: string, asks: string[], messages: Said[], first: number, answer: string, tools: string[] = []): void {
  const all = [...messages];
  // Stopped in the middle: a call without its result cannot be told to a provider.
  const at = all.map((m) => m.role === "assistant" && Boolean(m.tool_calls?.length)).lastIndexOf(true);
  if (at >= 0 && all.slice(at + 1).filter((m) => m.role === "tool").length < all[at].tool_calls!.length) all.splice(at);
  if (all.length <= first) return;
  if (all[all.length - 1].role !== "assistant" || all[all.length - 1].tool_calls?.length) all.push({ role: "assistant", content: answer.trim() || "(The user stopped the work here.)" });
  const before = kept.get(id)?.turns.slice(0, asks.length - 1) ?? [];
  let turns = before.length === asks.length - 1 && before.every((t, i) => t.ask === asks[i] && t.start < first) ? before : [];
  if (turns.length < asks.length - 1) {
    // From the text only: each request is one message.
    const starts = all.slice(0, first).flatMap((m, i) => (m.role === "user" ? [i] : []));
    if (starts.length !== asks.length - 1) return void kept.delete(id);
    turns = starts.map((start, i) => ({ ask: asks[i], start }));
  }
  kept.delete(id);
  kept.set(id, { turns: [...turns, { ask: asks[asks.length - 1], start: first }], messages: all, tools, at: Date.now() });
  while (kept.size > MANY) kept.delete(kept.keys().next().value!);
}
export const forget = (id: string) => void kept.delete(id);
