/**
 * Work in what the user has open, by its own program and not by clicks: it is looked at, the model says the steps, they are done, it is looked
 * at again. Shared by PowerPoint (slidesLive.ts) and the folders of the Explorer (foldersLive.ts). Deleting is always asked.
 */
import { agreed, isReadOnly } from "./folder.ts";
import { saysChanged } from "./followUp.ts";
import { SAVE } from "./office.ts";
import { upTo } from "./room.ts";
import type { ScreenWork } from "./screen.ts";

export interface LiveDid { do: string; ok: boolean; why?: string; name?: string; count?: number; /** What a step that looks gave, for the model. */ told?: string }
export interface Live<Seen, Step extends { do: string }> {
  /** As it is now, or why it cannot be used ("" = by other ways). */
  see: () => Promise<Seen | string>;
  prompt: (seen: Seen) => string;
  steps: object;
  check: (x: any, seen: Seen) => Step | string;
  /** What is asked before these steps, in words; null: nothing. */
  danger: (steps: Step[], seen: Seen) => { title: string; detail: string } | null;
  /** Before the first change. What it gives is why nothing may be changed. */
  before?: (steps: Step[], seen: Seen) => Promise<string>;
  run: (steps: Step[], seen: Seen) => Promise<LiveDid[]>;
  /** These steps change nothing that could be lost. */
  looks: Set<string>;
  /** The result of these is needed for the next answer. */
  reads: Set<string>;
  named: RegExp; where: string; saying: string;
}
const T: Record<string, [some: string, no: string, fail: string, long: string]> = {
  en: ["Done in part", "Nothing was changed.", "I could not do it", "it is too much for one go; ask for one part of it"],
  fr: ["Fait en partie", "Rien n'a été changé.", "Je n'ai pas pu le faire", "c'est trop pour une seule fois ; demandez une partie"],
  ar: ["تم جزء من العمل", "لم يتغير شيء.", "لم أستطع القيام بذلك", "هذا كثير دفعة واحدة، اطلب جزءا منه"],
};
const ASKS = /\b(provide|specify|tell me|give me|share|send|upload|attach)\b.{0,60}\b(path|file|folder|presentation|slide|document)\b|\bwhich (file|folder|presentation|slide|one)\b|\b(indique[rz]?|pr[ée]cise[rz]?|fourni\w*|envoye[rz]?)\b.{0,60}\b(chemin|fichier|dossier|pr[ée]sentation)\b|(حدد|أعطني|اعطني|زودني|أرسل|ارسل).{0,60}(مسار|ملف|مجلد|عرض)/i;
/** "Renamed the three files": said of these things, beside what is said of a text. */
const SAYS = /\b(?:i|we)(?:'ve| have)?(?: just| now)? (?:renamed|moved|copied|sorted|created|made|put|deleted|added|changed|duplicated|undone|resized)\b|^\W*(?:done|renamed|moved|copied|sorted|created|deleted|added|changed|duplicated|undone)\b|\b(?:has|have|is|are|was|were) (?:now |been )*(?:renamed|moved|copied|sorted|created|deleted|added|changed|bigger|smaller|duplicated|undone)\b|\bj'ai (?:bien )?(?:renomm|d[ée]plac|copi|class|cr[ée][ée]|supprim|ajout|chang|agrandi|r[ée]duit)|(?:نقلت|نسخت|أنشأت|حذفت|أضفت|غيرت|كبرت|صغرت|رتبت)|تمت? (?:إعادة|نقل|نسخ|إنشاء|حذف|إضافة|تغيير|تكبير|تصغير|ترتيب)/im;
const says = (t: string) => saysChanged(t) || SAYS.test(t.replace(/’/g, "'"));
const S = { type: "string" }, B = { type: "boolean" };

/** The answer for the user; null when the request is not about what is open there. */
export async function liveWork<Seen, Step extends { do: string }>(w: ScreenWork, l: Live<Seen, Step>): Promise<{ text: string; changed: boolean } | null> {
  const [some, no, fail, long] = T[w.lang] ?? T.en;
  if (isReadOnly()) return null;
  const first = await l.see().catch((e) => (w.signal?.aborted ? String(e) : (console.error(`${l.where}:`, String(e?.message ?? e).slice(0, 300)), "")));
  if (typeof first === "string") return first ? { text: `${fail}: ${first}.`, changed: false } : null;
  let seen: Seen = first;
  const schema = { type: "object", properties: { here: B, steps: { type: "array", items: l.steps }, done: B, say: S }, required: ["here", "steps", "done", "say"] }, told: string[] = [];
  let changed = false, acted = false, ready = false, trouble = "", said = "", sentBack = false, tries = 0;
  for (let round = 0; round < 6 && !w.signal?.aborted; round++) {
    let r: any;
    try {
      r = await w.model(`${l.prompt(seen)}
${w.before ? `\nEarlier in this conversation (what the user asks now is NOT done yet, whatever was said there):\n${w.before}\n` : ""}
The user asks: ${w.ask}
${told.length ? `\nDone so far (what is shown above is as it is now, after it):\n${told.join("\n").slice(-upTo(6000, 40_000))}\n` : ""}
- here: false only when the request has clearly nothing to do with this (a song, the weather, a website).
- done: true when these steps are the last ones. False only to see the result of a step first.
- say: when done, one or two short sentences in the language of the user: what was done, or the answer to the question. Never offer more.
Do all that is asked, and nothing else. Choose the small things yourself. Your answer is JSON.`, schema, upTo(3500, 16_000), []);
    } catch (e) {
      if (w.signal?.aborted || !(e instanceof SyntaxError)) throw e;
      trouble = long;
      told.push("Nothing of this turn was done: your answer was too long and was cut. Do one part now, with done = false, then the next.");
      continue;
    }
    if (w.signal?.aborted) break;
    if (!r) { trouble = "the model gave no steps"; break; }
    const say = String(r.say ?? "").trim(), given = Array.isArray(r.steps) ? r.steps.slice(0, 60) : [];
    if (r.here === false && !changed && !acted && !given.length) {
      if (sentBack || !l.named.test(w.ask)) return null;
      sentBack = true;
      told.push(`It IS for this: the user names it, and it is open. Set here = true and give the steps for: ${w.ask}`);
      continue;
    }
    if (!given.length && !changed && !sentBack && ASKS.test(say)) { sentBack = true; told.push(`You said "${say.slice(0, 150)}". Do not ask: all of it is open and shown above. Choose what fits and give the steps.`); continue; }
    const steps: Step[] = [];
    let wrong = "";
    for (const x of given) { const s = l.check(x, seen); if (typeof s === "string") { wrong = s; break; } steps.push(s); }
    if (!wrong && steps.some((s) => s.do === "save") && !SAVE.test(w.ask)) wrong = "the user did not ask to save: no step save";
    if (wrong) { told.push(`Nothing of this turn was done: ${wrong}.`); trouble = wrong; continue; }
    if (!steps.length) {
      said = say || said;
      if (!changed && !acted && says(said) && ++tries <= 2) { trouble = "no step changed anything"; told.push(`Nothing is changed yet, and you said "${said.slice(0, 150)}". Give the steps that do it.`); continue; }
      trouble = !said && !changed && !acted ? "the model gave no steps" : !changed && !acted && says(said) ? "no step changed anything" : "";
      break;
    }
    const q = l.danger(steps, seen);
    if (q && !(await agreed(q.title, q.detail, true))) return { text: changed ? `${some}.` : no, changed };
    if (!ready && steps.some((s) => !l.looks.has(s.do))) { const why = (await l.before?.(steps, seen)) ?? ""; if (why) return { text: `${fail}: ${why}.`, changed }; ready = true; }
    w.say(l.saying);
    const did = await l.run(steps, seen);
    trouble = "";
    for (const [i, s] of steps.entries()) {
      const d = did[i];
      if (!d) { told.push(`${s.do}: not done, the step before it failed.`); continue; }
      if (!d.ok) { trouble = d.why ?? "it failed"; told.push(`${s.do}: FAILED: ${trouble}. Do it another way, or stop and say it.`); continue; }
      if (l.looks.has(s.do)) acted ||= !l.reads.has(s.do); else changed = true;
      told.push(`${s.do}: done${d.name ? ` (${d.name})` : ""}${d.count ? `, ${d.count}` : ""}${d.told ? `\n${d.told}` : ""}`);
    }
    said = say || said;
    if (r.done && !trouble && said && !steps.some((s) => l.reads.has(s.do))) break;
    if (steps.some((s) => !l.reads.has(s.do))) { const n = await l.see().catch(() => ""); if (typeof n === "string") break; seen = n; }
  }
  if (trouble) return { text: `${changed ? `${some}. ` : ""}${fail}: ${trouble === "the model gave no steps" && said ? said : trouble}.`, changed };
  return { text: said || (changed || acted ? "OK" : no), changed };
}
