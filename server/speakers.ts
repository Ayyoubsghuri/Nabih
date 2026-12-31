/**
 * The names of the persons of a recording, from what is said in it: a chairman gives the floor to someone, a guest says who they are.
 * The model reads, for each voice, the words just before it speaks and its first words; a name that is not in those words is not taken.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CACHE, type Said } from "./transcribe.ts";

export type Names = Record<string, string>;
/** Asks the model for a JSON object of this form. */
export type AskJson = (prompt: string, format: object) => Promise<any>;

const keyOf = (said: Said[]) => crypto.createHash("sha1").update(JSON.stringify(said.map((x) => [x.from, x.who, x.text]))).digest("hex");
const fileOf = (said: Said[]) => path.join(CACHE, `names_${keyOf(said)}.json`);
/** The names already known for this recording (its voices still have their numbers). */
export function knownNames(said: Said[]): Names | null {
  try {
    return JSON.parse(fs.readFileSync(fileOf(said), "utf-8"));
  } catch {
    return null;
  }
}
export function keepNames(said: Said[], names: Names) {
  fs.mkdirSync(CACHE, { recursive: true });
  fs.writeFileSync(fileOf(said), JSON.stringify(names));
}

/** Letters written in several ways count as one. */
const plain = (s: string) => s.normalize("NFKD").replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").toLowerCase();
const words = (s: string) => (plain(s).match(/[\p{L}\p{N}]+/gu) ?? []).map((w) => (w.length > 4 ? w.replace(/^(وال|بال|لل|ال)/, "") : w));
/** Every word of the name was said there. */
export function wasSaid(name: string, there: string) {
  const heard = new Set(words(there)), w = words(name).filter((x) => x.length > 1);
  return w.length > 0 && w.every((x) => heard.has(x));
}

/** Without the signs and the polite words around it. */
const POLITE = /^(?:(?:ال)?سيدة?|المحترمة?|m\.?|mr\.?|mrs\.?|ms\.?|mme\.?|monsieur|madame|sir|señora?)\s+|\s+(?:المحترمة?|المحترمون)$/iu;
function bare(x: string) {
  let t = x.replace(/[«»"“”()\[\]:*_#\n،,]/g, " ").replace(/\s+/g, " ").trim();
  while (POLITE.test(t)) t = t.replace(POLITE, "").replace(/^المحترمة? /, "").trim();
  return /^(?:(?:ال)?سيدة?|المحترمة?|monsieur|madame|sir|voice.*|unknown|\d*)$/i.test(t) ? "" : t;
}

/** others: what the others say around it; own: its words where it says who it is. */
interface Scene { voice: string; seconds: number; text: string; others: string; own: string }
const THANKS = /(?:شكرا|أشكر|نشكر|merci|thank(?:s| you)|gracias)(?:[^.!?؟،,;؛\n]{0,60})/giu;
const IAM = /(?:^|[^\p{L}])(?:أنا|انا|معكم|اسمي|سميتي|je suis|je m['’]appelle|ici|my name is|i am|i['’]m|this is|me llamo|soy)\s+(.{3,60})/giu;
/** For each voice: what the others say just before it speaks, and how it begins, the first times that it speaks. */
export function scenes(said: Said[]): Scene[] {
  const turns: Said[] = [];
  for (const x of said) {
    const last = turns[turns.length - 1];
    if (last && last.who === x.who) (last.to = x.to), (last.text += ` ${x.text}`);
    else turns.push({ ...x });
  }
  const out = new Map<string, { seconds: number; at: string[]; others: string[]; own: string[] }>();
  turns.forEach((t, i) => {
    if (!t.who) return;
    const v = out.get(t.who) ?? { seconds: 0, at: [], others: [], own: [] };
    v.seconds += t.to - t.from;
    out.set(t.who, v);
    // Very short words ("yes", "thank you") tell nothing about who speaks; a name is given before a real speech.
    if (v.at.length >= 3 || (t.text.length < 25 && v.at.length)) return;
    const before = turns[i - 1], after = turns[i + 1];
    // Thanks go to the one who has just spoken; what comes with them names the next one.
    const handed = before?.text.slice(-320).replace(THANKS, " … ").trim() ?? "", thanked = (after?.text.slice(0, 140).match(THANKS) ?? []).join(" … ");
    v.others.push(handed, thanked);
    v.own.push(...[...t.text.slice(0, 260).matchAll(IAM)].map((m) => m[1]));
    const own = `${t.text.slice(0, 200)}${t.text.length > 200 ? "…" : ""}`;
    v.at.push([handed && `Just before, someone else says: «${handed}»`, `Then THIS VOICE says: «${own}»`, thanked && `Just after, someone else says to it: «${thanked}»`].filter(Boolean).join("\n"));
  });
  return [...out].map(([voice, v]) => ({ voice, seconds: v.seconds, text: v.at.join("\n--\n"), others: v.others.join("\n"), own: v.own.join("\n") }));
}

const FORM = { type: "object", required: ["name", "title"], properties: { name: { type: "string" }, title: { type: "string" } } };
const prompt = (s: Scene) => `Who is THIS VOICE? It is one voice of a recording that was written down. Answer ONLY from these words.

${s.text}

- "The floor is for Mr X", "أعطي الكلمة للسيد فلان", "la parole est à M. X", said just before: this voice is X.
- "Thank you Mr X", said just after: this voice is X.
- The persons that THIS VOICE greets, thanks or speaks of are OTHER persons, never itself. It can say who it is ("I am …").
- name: the first and last name, copied letter by letter, without "Mr" or a title. Not said: "".
- title: the role of this voice as the others say it (النائب، الوزيرة، الرئيس, minister, chairman…), copied. Not said: "".
- Not sure: "".

JSON: {"name": "", "title": ""}`;

/** The name of each voice that the recording itself tells. */
export async function findNames(said: Said[], ask: AskJson, say: (s: string) => void = () => {}): Promise<Names> {
  const all = scenes(said).sort((a, b) => b.seconds - a.seconds).slice(0, 40);
  const found: Array<{ voice: string; seconds: number; name: string; title: string }> = [];
  let answered = 0, tried = 0;
  // The chairman: nobody gives them the floor, but the others thank them by their title, again and again.
  const ROLE = /(?:شكرا|merci|thank you)[\s,،]*(?:لكم|لك)?\s*((?:السيدة?|monsieur l[ea]|madame l[ea]|mr\.?|madam)\s+\p{L}+)/iu;
  const chairs = all.flatMap((s) => {
    const by = new Map<string, number>();
    for (const l of s.others.split("\n")) { const t = ROLE.exec(l)?.[1]; if (t) by.set(t, (by.get(t) ?? 0) + 1); }
    const best = [...by].sort((x, y) => y[1] - x[1])[0];
    return best && best[1] > 1 ? [{ voice: s.voice, seconds: s.seconds, name: "", title: best[0] }] : [];
  });
  // One voice at a time: a small model gives the name of one to another when it sees several.
  for (const [i, s] of all.entries()) {
    if (!s.others.trim() && !s.own.trim()) continue;
    tried++;
    say(`looking for the names in what is said: voice ${i + 1} of ${all.length}…`);
    const v = await ask(prompt(s), FORM).catch(() => null);
    if (!v || typeof v !== "object") continue;
    answered++;
    // Said to this voice by the others, or by itself about itself.
    const take = (x: unknown) => { const t = bare(String(x ?? "")); return t && t.length < 70 && [...s.others.split("\n"), ...s.own.split("\n")].some((l) => wasSaid(t, l)) ? t : ""; };
    const name = take(v.name), title = take(v.title);
    if (name || title) found.push({ voice: s.voice, seconds: s.seconds, name, title: name && (plain(title).includes(plain(name)) || plain(name).includes(plain(title))) ? "" : title });
  }
  if (tried && !answered) throw new Error("the model did not answer");
  for (const c of chairs) {
    const f = found.find((x) => x.voice === c.voice);
    if (!f) found.push(c);
    else if (!f.name) f.title = c.title;
  }
  // One name for two voices: the one that speaks the longest has it, the other keeps its number.
  const names: Names = {}, taken = new Set<string>();
  for (const f of found.sort((a, b) => Number(Boolean(b.name)) - Number(Boolean(a.name)) || b.seconds - a.seconds)) {
    const key = words(f.name || f.title).join(" ");
    if (names[f.voice] || taken.has(key)) continue;
    taken.add(key);
    names[f.voice] = f.name && f.title ? `${f.name} (${f.title})` : f.name || f.title;
  }
  return names;
}

/** Words of a request that asks only for what is said, as it is said. Any other word: the request is for the model. */
const ONLY = new Set(words(`transcribe transcript transcription transcrire transcris transcrivez transcrit retranscris write down type out convert turn into text texte
 this that the a an it its all whole full entire complete everything of in to for from with and also add put include please pls can could you me my i want need give show do
 audio sound recording record file video mp3 wav m4a mp4 meeting session interview call conversation speech
 persons person people speaker speakers names name who whos speak speaks speaking spoke talk talks talking is are was were says said say tell each every one voice voices identify label separate by there timestamps timestamp times time minutes
 word docx document txt save as
 ce cet cette ces le la les l un une du de des d tout toute tous et avec ajoute ajouter ajoutez mets mettre les noms nom personnes personne qui parle parlent parlant intervenants intervenant locuteurs locuteur orateurs svp stp s il vous te plait moi fichier enregistrement son reunion seance en au sur document écris ecris ecrire
 فرغ فرغلي تفريغ اكتب اكتبلي كتب كتبلي انسخ حول حولو الى إلى نص هذا هذه هاد هادا هادشي الملف الصوتي الصوت التسجيل المقطع الفيديو الجلسة الاجتماع كامل كاملا كله كلو مع و في ف من على لي ليا اضف أضف زيد ضيف اسماء أسماء سميات الاسماء الأسماء الاشخاص الأشخاص الناس المتحدثين المتحدث المتكلمين المتدخلين اللي الذين الذي يتكلم يتحدث يتكلمون يتحدثون كيهضر كيهضرو كيتكلم كيتكلمو شكون عافاك المرجو وورد بصيغة ملف ما قيل فيه ديال`));
const WRITE = /transcri|retranscri|\bwrite (down|out)|\binto text|en texte|[ée]cris|فرّ?غ|تفريغ|اكتب|كتب|إلى نص|الى نص/i;
export function onlyWriting(request: string) {
  const w = words(request);
  return w.length > 0 && w.length < 45 && WRITE.test(request) && w.every((x) => ONLY.has(x) || /^\d+$/.test(x));
}
