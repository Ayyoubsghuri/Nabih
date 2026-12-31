/**
 * Every request must fit in the context of the model: a prompt that is too long is refused by Ollama ("the prompt is
 * longer than the context length"), and leaves no room to think. What matters least is shortened first, and what the
 * plan needs is kept. If the model has less room than asked for, the request is shortened again and sent again.
 */
export interface FitMessage { role: string; content: string; thinking?: string; tool_calls?: any[]; tool_name?: string; images?: string[]; [k: string]: unknown }
type Tool = { type?: string; function: { name: string; description: string; parameters: any } };

/** About how many tokens a text takes: Latin text about 3.6 characters each, Arabic about 2.3. */
export function tokens(s: string): number {
  let wide = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0x24f) wide++;
  return Math.ceil((s.length - wide) / 3.6 + wide / 2.3);
}
const ofMessage = (m: FitMessage) => 6 + tokens(m.content ?? "") + tokens(m.thinking ?? "") + (m.tool_calls?.length ? tokens(JSON.stringify(m.tool_calls)) : 0) + (m.images?.length ?? 0) * 1200;
export const size = (body: Record<string, any>) =>
  (body.messages as FitMessage[]).reduce((n, m) => n + ofMessage(m), 0) + (body.tools ? tokens(JSON.stringify((body.tools as Array<{ later?: boolean }>).filter((t) => !t.later))) : 0);

/** The beginning and the end of a text; the middle goes. */
export function middleCut(s: string, max: number): string {
  if (s.length <= max) return s;
  const end = Math.floor(max * 0.3);
  return `${s.slice(0, max - end)}\n… (${s.length - max} characters left out)\n${s.slice(-end)}`;
}
const sentence = (s: string, max: number) => {
  const first = s.split(/(?<=[^.\s]{3}[.:])\s/)[0];
  return first.length <= max ? first : `${first.slice(0, max - 1)}…`;
};
/** A tool with shorter explanations: the names, the types and the choices all stay. */
function slim(t: Tool, more: number, each: number): Tool {
  const go = (p: any): any => {
    if (!p || typeof p !== "object") return p;
    const { description, ...rest } = p;
    const out: any = { ...rest };
    if (description && each) out.description = sentence(String(description), each);
    if (rest.properties) out.properties = Object.fromEntries(Object.entries(rest.properties).map(([k, v]) => [k, go(v)]));
    if (rest.items) out.items = go(rest.items);
    return out;
  };
  return { ...t, function: { ...t.function, description: sentence(t.function.description, more), parameters: go(t.function.parameters) } };
}

/** The room of each model, when it turned out to be smaller than what was asked for. */
const room = new Map<string, number>();
export const tooLong = (e: unknown) => /context (length|window|size)|prompt (is )?(too long|longer)|exceed\w* .{0,40}context|input (is )?too long/i.test(String(e));
/** Called when the model refuses a request for its length: how much it can take now. */
export function lessRoom(model: string, body: Record<string, any>, error: unknown): void {
  const said = [...String(error).replace(/\(HTTP \d+\)/g, "").matchAll(/\b(\d{4,6})\b/g)].map((m) => Number(m[1]));
  const now = Math.min(size(body), limitOf(model, body));
  const told = said.length ? Math.min(...said) : Infinity;
  room.set(model, Math.max(1500, Math.floor(Math.min(now * 0.62, told * 0.75))));
}
function limitOf(model: string, body: Record<string, any>): number {
  const ctx = Number(body.options?.num_ctx) || 32768;
  // Room for the thinking and the answer.
  return Math.min(room.get(model) ?? Infinity, Math.floor(ctx - Math.min(Math.max(Number(body.options?.num_predict) || 0, 7000), ctx * 0.35)));
}

/** The same request, short enough for the model. `keep` = the tools the plan needs. The messages given are not changed. */
export function fit(body: Record<string, any>, keep: Set<string> = new Set()): Record<string, any> {
  const max = limitOf(String(body.model), body);
  if (size(body) <= max) return body;
  const full: Tool[] | undefined = body.tools;
  const out: Record<string, any> = { ...body, messages: (body.messages as FitMessage[]).map((m) => ({ ...m })) };
  const ms: FitMessage[] = out.messages;
  const lastUser = ms.map((m) => m.role).lastIndexOf("user");
  const results = ms.map((m, i) => (m.role === "tool" ? i : -1)).filter((i) => i >= 0);
  // The request itself is the first message of the user after the last answer; reminders come after it.
  let ask = lastUser;
  for (let i = lastUser; i > 0 && !(ms[i].role === "assistant" && !ms[i].tool_calls?.length); i--) if (ms[i].role === "user") ask = i;
  const tools = (mine: [number, number], others: [number, number] | null) => {
    if (full) out.tools = full.filter((t) => others || keep.has(t.function.name)).map((t) => (keep.has(t.function.name) ? slim(t, ...mine) : slim(t, ...others!)));
  };
  const cutCalls = (n: number, until: number) => ms.forEach((m, i) => {
    if (m.tool_calls?.length && i < until) m.tool_calls = m.tool_calls.map((c) => ({ ...c, function: { ...c.function, arguments: short(c.function?.arguments, n) } }));
  });
  const steps: Array<() => void> = [
    () => tools([2000, 400], [200, 60]),
    () => { ms.forEach((m, i) => { if (m.thinking && i < ms.length - 1) delete m.thinking; }); },
    () => { for (const i of results.slice(0, -2)) ms[i].content = middleCut(ms[i].content, 900); },
    () => cutCalls(600, results[results.length - 1] ?? 0),
    () => { ms.forEach((m, i) => { if (i > 0 && i < ask && m.role !== "tool") m.content = middleCut(m.content, 700); }); },
    () => tools([900, 160], [110, 0]),
    () => { for (const i of results) ms[i].content = middleCut(ms[i].content, 3500); },
    () => { if (ms[0].role === "system") ms[0].content = lines(ms[0].content, 12000); },
    () => { if (keep.size) tools([900, 160], null); },
    () => { if (ask > 1) for (let i = 1; i < ask; i++) (ms[i].content = middleCut(ms[i].content, 200)), delete ms[i].images; },
    () => { for (const i of results) ms[i].content = middleCut(ms[i].content, 1200); },
    () => cutCalls(300, ms.length),
    () => { if (ms[0].role === "system") ms[0].content = lines(ms[0].content, 5000); },
    () => { if (ask >= 0) ms[ask].content = middleCut(ms[ask].content, 6000); },
    () => tools([200, 60], keep.size ? null : [70, 0]),
    () => { if (ms[0].role === "system") ms[0].content = lines(ms[0].content, 2200); for (const m of ms) if (m.role !== "system") m.content = middleCut(m.content, 1500); },
  ];
  for (const s of steps) {
    s();
    if (size(out) <= max) break;
  }
  return out;
}
function short(v: any, n: number): any {
  if (typeof v === "string") return v.length > n ? `${v.slice(0, n)}…` : v;
  if (Array.isArray(v)) return JSON.stringify(v).length > n * 2 ? v.slice(0, 3).map((x) => short(x, n)) : v;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, short(x, n)]));
  return v;
}
/** Instructions made shorter: every line loses its end, so that no rule disappears whole. */
function lines(s: string, max: number): string {
  if (s.length <= max) return s;
  const all = s.split("\n").filter((l) => l.trim());
  let lo = 20, hi = 4000;
  while (hi - lo > 10) {
    const mid = (lo + hi) >> 1;
    if (all.reduce((n, l) => n + Math.min(l.length, mid) + 1, 0) > max) hi = mid;
    else lo = mid;
  }
  return middleCut(all.map((l) => (l.length > lo ? `${l.slice(0, lo)}…` : l)).join("\n"), max + 200);
}
