/**
 * What was done in each conversation: the request, the steps with their results, and whether it came to its end.
 * A model of this computer gets the words of a conversation from the window; this gives it back its own work, so that
 * "complete it", "and the second one?" or a restart of the computer do not find a model that has forgotten everything.
 * One small file for each conversation in the state folder, written after every step. Nothing goes from one to another.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { STATE } from "./config.ts";

export interface Done { name: string; args: Record<string, unknown>; ok: boolean; text: string; files: string[] }
export interface Turn { /** The words of the user. */ ask: string; /** What they were about: the request that "continue" goes on with. */ task: string; steps: Done[]; end: "working" | "done" | "stopped" | "error"; at: number }

const DIR = path.join(STATE, "talks"), MANY = 60, TURNS = 8;
const fileOf = (id: string) => path.join(DIR, `${crypto.createHash("sha1").update(id).digest("hex").slice(0, 20)}.json`);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.ceil(n * 0.7))}\n…\n${s.slice(-Math.floor(n * 0.3))}` : s);
const small = (v: unknown, n: number): unknown => typeof v === "string" ? cut(v, n) : Array.isArray(v) ? v.slice(0, 30).map((x) => small(x, Math.max(80, n >> 2))) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, small(x, Math.max(80, n >> 1))])) : v;

/** The turns before this request, those the window still shows. A message that was changed or asked again: what followed it is gone. */
function before(id: string, asks: string[]): Turn[] {
  let all: Turn[] = [];
  try { all = JSON.parse(fs.readFileSync(fileOf(id), "utf-8")); } catch { /* a new conversation */ }
  const out: Turn[] = [];
  for (let i = asks.length - 1; i >= 0 && all.length; i--) {
    const at = all.map((t) => t.ask).lastIndexOf(asks[i]);
    // A voice note: its words came to the window after the request.
    const n = at >= 0 ? at : !all.at(-1)!.ask.trim() && i === asks.length - 1 ? all.length - 1 : -1;
    if (n < 0) continue;
    out.unshift(all[n]);
    all = all.slice(0, n);
  }
  // Still "working": Nabih or the computer was closed in the middle.
  return out.map((t) => (t.end === "working" ? { ...t, end: "stopped" } : t));
}

export function beginStory(id: string, asks: string[]) {
  const past = before(id, asks.slice(0, -1)), ask = asks.at(-1) ?? "", now: Turn = { ask, task: ask, steps: [], end: "working", at: Date.now() };
  const running = new Map<string, Done>();
  const save = () => {
    try {
      fs.mkdirSync(DIR, { recursive: true });
      const list = [...past.map((t, i) => (i < past.length - 1 ? { ...t, steps: t.steps.map((s) => ({ ...s, text: cut(s.text, 300) })) } : t)), now].slice(-TURNS), file = fileOf(id);
      fs.writeFileSync(`${file}.part`, JSON.stringify(list), { mode: 0o600 });
      fs.renameSync(`${file}.part`, file);
    } catch { /* the work goes on without it */ }
  };
  save();
  return {
    last: past.at(-1) ?? null,
    now,
    event: (e: Record<string, any>) => {
      const t = e.toolCall;
      if (e.type === "tool_call" && t?.name) running.set(String(t.id), { name: String(t.name), args: small(t.arguments ?? {}, 1500) as Record<string, unknown>, ok: false, text: "", files: [] });
      else if (e.type === "tool_result" && t?.id && running.has(String(t.id))) {
        const s = running.get(String(t.id))!;
        running.delete(String(t.id));
        now.steps.push({ ...s, ok: t.status !== "error", text: cut(String(t.result?.output ?? t.error ?? ""), 4000), files: (t.result?.files ?? []).map(String) });
        if (now.steps.length > 40) now.steps.splice(0, now.steps.length - 40);
        save();
      }
    },
    end: (how: Turn["end"]) => { now.end = how; now.at = Date.now(); save(); },
  };
}
export function forgetStories(ids: string[]) { for (const id of ids) fs.rmSync(fileOf(id), { force: true }); }
/** At the start: only the last conversations are kept. */
export function tidyStories() {
  try {
    const all = fs.readdirSync(DIR).map((f) => path.join(DIR, f)).map((p) => ({ p, at: fs.statSync(p).mtimeMs })).sort((a, b) => b.at - a.at);
    for (const x of all.slice(MANY)) fs.rmSync(x.p, { force: true });
  } catch { /* none yet */ }
}

const GO = /\b(?:(?:did ?n[o']?t|did not|haven'?t|have not) (?:do|does|done|dop?|send|sent|write|click|open|work|finish)\w*(?: (?:any|no)thing)?|nothing (?:happened|was (?:sent|done|written))|not (?:sent|done|written|working)|rien (?:fait|envoy[ée]|[ée]crit)|continue[rz]?|go on|go ahead|carry on|keep going|proceed|resume|complete[dr]?|finish(?:ed)?|incomplete|try again|retry|redo|again|the rest|where (?:you|u) (?:stopped|left)|vas-y|termine[rz]?|finis(?:sez)?|compl[eè]te[rz]?|la suite|le reste|reprends|r[ée]essaie|refais|encore|pas (?:fini|termin[ée]|complet))(?!\p{L})|(?:^|\s)(?:و)?(?:كمل|كمّل|أكمل|اكمل|كملها?|كمليها|أتمم|اتمم|تابع|واصل|استمر|زيد كمل|الباقي|عاود|أعد المحاولة|ما ?كملتي?ش\p{L}*|مكملتي?ش|ما ?درتي? والو|ما ?صيفطتي?ش\p{L}*|لم تفعل شيئا?|لم ترسل\p{L}*|لم تكمل\p{L}*|ناقص)(?!\p{L})/iu;
const LITTLE = new Set("a an the it this that them these those all of to and but so please pls plz just now then ok okay yes you u i me my your we is are was not no n't dont don't didnt didn't did do does have has had havent haven't isnt isn't still yet what whatever which with for from on in at up task work job request thing things one rest part it's its lets let's hey bro dude nabih want need can could would should tell told said ask asked everything le la les l un une de du des et mais donc ce ça ca cela tu vous n ne pas je moi il elle est c'est s'il te vous plait plaît stp svp maintenant tout toute travail tâche demande راه را دابا عافاك من فضلك هذا هاد هادشي هذه العمل المهمة الطلب لي ليا و في ما لا".split(" "));
/** "Continue", "complete it", "you didn't finish": no subject of its own, it is about the request before. */
export function goesOn(said: string): boolean {
  const t = said.trim();
  if (!t || t.length > 120 || !GO.test(t)) return false;
  const own = t.toLowerCase().replace(new RegExp(GO.source, "giu"), " ").replace(/['’]/g, "'").match(/[\p{L}\p{N}'.]+/gu)?.map((w) => w.replace(/^['.]+|['.]+$/g, "")).filter((w) => w && !LITTLE.has(w)) ?? [];
  return own.length <= 1;
}
/** They want it from the beginning, not from where it stands. */
export const fromStart = (said: string) => /\b(?:from (?:the )?(?:start|beginning|scratch|zero)|start over|depuis le d[ée]but|[àa] z[ée]ro)\b|من الأول|من الاول|من البداية|من الصفر/i.test(said);
/** The work of a program that was stopped or doubted: where it stands is on the screen. */
export const FROM_HERE = "\n\n(What was asked before is taken up again. The open window was read just now, below. FIRST see in it, and in the steps above, how far the work is: a page or a program that is open, a conversation that is open, a text that is in its field, an answer that is ticked is DONE. Do not open it again and do not go back to the start: take the first step that is still missing, in the window as it is. Believe the window, not what was said before: what you do not see there was not done.)";
/** Short words after a work are mostly about it: "make it blue", "and the second one?". */
export const speaksOfIt = (said: string) => said.trim().split(/\s+/).length <= 14;
/** The steps of a turn as the model itself made them: calls and results, in the room there is. The last ones are kept longest. */
export function replay(t: Turn, room: number, known: (name: string) => boolean): Array<Record<string, any>> {
  const out: Array<Record<string, any>> = [];
  let left = room;
  for (const s of [...t.steps].reverse()) {
    if (!known(s.name)) continue;
    if (left < 200 || out.length >= 24) break;
    const text = cut(s.text, Math.min(3000, Math.max(200, Math.floor(left * 0.6)))), args = small(s.args, 500) as Record<string, unknown>;
    left -= text.length + JSON.stringify(args).length;
    out.unshift({ role: "assistant", content: "", tool_calls: [{ function: { name: s.name, arguments: args } }] }, { role: "tool", tool_name: s.name, content: text });
  }
  return out;
}
/** For the planner, in words. */
export const told = (t: Turn) => `[done for it: ${t.steps.slice(-8).map((s) => `${s.name}${s.files.length ? ` → ${s.files.join(", ")}` : ""}${s.ok ? "" : " (failed)"}`).join("; ") || "nothing yet"}${t.end === "done" ? "" : "; it was CUT OFF before the end"}]`;
