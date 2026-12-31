/**
 * What was done once in the windows of the computer, kept under a name and done again without the model.
 * Only what the user kept, only by its whole name: nothing is taken because it looks alike, so one work never takes the place of another.
 * The numbers of the elements are not kept (they are new each time) but what they are: when one is not there, or is there twice, it stops
 * and the model goes on from that place.
 */
import fs from "node:fs";
import path from "node:path";
import { HOME } from "./toolkit.ts";

export interface Mark { role: string; name: string }
export interface Kept { /** What was opened first. */ open?: string; program: string; title: string; steps: Array<Record<string, any> & { on?: Mark; onto?: Mark }> }
export interface Automation { name: string; ask: string; made: string; calls: Kept[] }

const DIR = path.join(HOME, "automations");
const plain = (s: string) => s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const fileOf = (name: string) => path.join(DIR, `${encodeURIComponent(plain(name)).slice(0, 150)}.json`);
const clean = (s: string) => s.trim().replace(/^["'«“”]+|["'»“”.!]+$/g, "").trim().slice(0, 60);
export function automations(): Automation[] {
  try { return fs.readdirSync(DIR).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), "utf-8")) as Automation).sort((a, b) => a.name.localeCompare(b.name)); } catch { return []; }
}
export const forgetAutomations = () => fs.rmSync(DIR, { recursive: true, force: true });

const WORD = String.raw`(?:automations?|recipes?|automatisations?|recettes?|أتمتة|اتمتة|وصفة)`;
const SAVE = new RegExp(String.raw`^\W*(?:please |stp )?(?:save|keep|enregistre[rz]?|garde[rz]?|احفظ|خبي|سجل)\s+(?:(?:this|it|that|ça|ca|cela|le|هذا|هاد الشي)\s+)?(?:as|comme|en|ك|كـ)?\s*(?:an? |une? |the )?${WORD}\s*(?:named|called|appelée?|nommée?|باسم|سميتها)?\s*[:\-]?\s*(.+)$`, "iu");
const DROP = new RegExp(String.raw`^\W*(?:delete|remove|forget|supprime[rz]?|oublie[rz]?|احذف|مسح)\s+(?:the |my |l'|la |هاد )?${WORD}\s*[:\-]?\s*(.+)$`, "iu");
const LIST = new RegExp(String.raw`^\W*(?:(?:show|list|see|what are|montre|liste|quelles sont|شنو هي|اعرض)\s+)?(?:my |the |me |all |mes |les )*${WORD}\W*$`, "iu");
const RUN = new RegExp(String.raw`^\W*(?:please |stp )?(?:run|start|do|launch|replay|lance[rz]?|exécute[rz]?|execute[rz]?|fais|شغل|شغّل|دير|نفذ)\s+(?:(?:the |my |l'|la |mon |ma )?${WORD}\s*[:\-]?\s*)?(.+)$`, "iu");

export type Asked = { do: "save" | "delete" | "run"; name: string } | { do: "list" };
/** What the user says about their automations; null: something else, for the model. */
export function automationAsk(ask: string, have = automations()): Asked | null {
  const t = ask.trim();
  if (t.length > 160 || /\n/.test(t)) return null;
  const found = (s?: string) => (s ? have.find((a) => plain(a.name) === plain(s)) : undefined);
  const s = SAVE.exec(t), d = DROP.exec(t), r = RUN.exec(t);
  if (s && clean(s[1])) return { do: "save", name: clean(s[1]) };
  if (d && clean(d[1])) return { do: "delete", name: clean(d[1]) };
  if (LIST.test(t)) return { do: "list" };
  // The whole name, never a part of it.
  const it = found(r?.[1]) ?? found(t);
  return it ? { do: "run", name: it.name } : null;
}

// ------------------------------------------------------------------ what was done, for the next "save this"
const done = new Map<string, Kept[]>();
/** A new request begins: what was done for the one before is not part of it. */
export const newWork = (conversation: string) => void done.delete(conversation);
export function noteDone(conversation: string, call: Kept) {
  if (!call.steps.length && !call.open) return;
  done.set(conversation, [...(done.get(conversation) ?? []), call].slice(-60));
  if (done.size > 20) done.delete(done.keys().next().value!);
}
/** Why it cannot be kept, or the automation. */
export function saveAutomation(conversation: string, name: string, ask: string): Automation | string {
  const calls = done.get(conversation) ?? [];
  if (!calls.some((c) => c.open || c.steps.length)) return "nothing";
  const blind = calls.flatMap((c) => c.steps).some((s) => (s.on && !s.on.name) || (s.onto && !s.onto.name));
  if (blind) return "nameless";
  const a: Automation = { name, ask, made: new Date().toISOString(), calls };
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(fileOf(name), JSON.stringify(a), { mode: 0o600 });
  return a;
}
export function deleteAutomation(name: string): boolean {
  const f = fileOf(name);
  if (!fs.existsSync(f)) return false;
  fs.rmSync(f);
  return true;
}

export interface Hands {
  /** One call of control_windows. */
  use: (args: Record<string, unknown>) => Promise<{ ok: boolean; text: string }>;
  /** The number of the one element that is this; how many there are when it is not one. */
  find: (window: string, program: string, m: Mark) => string | number;
  pause: (ms: number) => Promise<void>; stopped: () => boolean;
}
/** Does it again. at: what was done before it stopped, for the model that goes on. */
export async function runAutomation(a: Automation, h: Hands): Promise<{ ok: boolean; did: string[]; why: string }> {
  const mine = new Set<string>();
  let justOpened = false;
  const did: string[] = [], stop = (why: string) => ({ ok: false, did, why });
  for (const c of a.calls) {
    // A window it did not open itself must be the very same one: another file or page of that program is not it. After that, its program says which.
    if (justOpened) mine.add(c.program);
    justOpened = Boolean(c.open) && !c.program;
    const window = !c.open && !mine.has(c.program) || /^applicationframehost$/i.test(c.program) ? c.title : c.program;
    mine.add(c.program);
    if (c.open) {
      const r = await h.use({ steps: [{ do: "open", what: c.open }] });
      if (!r.ok) return stop(`"${c.open}" did not open: ${r.text.slice(0, 300)}`);
      did.push(`open ${c.open}`);
    }
    // Each step alone: what it changed is seen before the next one.
    for (const { on, onto, ...s } of c.steps) {
      if (h.stopped()) return stop("stopped by the user");
      const step: Record<string, unknown> = { ...s }, what = `${s.do}${on ? ` ${on.role} "${on.name}"` : ""}${onto ? ` onto "${onto.name}"` : ""}`;
      for (const [key, m] of [["ref", on], ["to", onto]] as const) {
        if (!m) continue;
        let ref: string | number = 0;
        for (let i = 0; i < 6 && typeof ref === "number" && !h.stopped(); i++) {
          if (i) await h.pause(700);
          const seen = await h.use({ window, steps: [{ do: "read", find: m.name }] });
          if (!seen.ok) return stop(`before "${what}": ${seen.text.slice(0, 300)}`);
          ref = h.find(window, c.program, m);
        }
        if (typeof ref === "number") return stop(`before "${what}": ${m.role} "${m.name}" is ${ref ? `there ${ref} times` : "not in the window"}`);
        step[key] = ref;
      }
      const r = await h.use({ window, steps: [step] });
      if (!r.ok) return stop(`"${what}" was not done: ${r.text.slice(0, 300)}`);
      did.push(what);
    }
  }
  return { ok: true, did, why: "" };
}
