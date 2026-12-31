/** "Undo" in the window: what the last request of this conversation made is taken out of resultats/, what it changed is put back. (cmd has its own journal, folder.ts.) */
import fs from "node:fs";
import path from "node:path";
import { OUT, STATE, WORK, rel } from "./config.ts";

interface Step { id: string; conv: string; end: number; made: string[]; changed: Array<{ path: string; copy: string }> }
const DIR = path.join(STATE, "undo"), LIST = path.join(DIR, "list.json"), KEPT = 15, ROOM = 300e6;

const read = (): Step[] => { try { return JSON.parse(fs.readFileSync(LIST, "utf-8")); } catch { return []; } };
function write(all: Step[]) {
  for (const s of all.slice(0, -KEPT)) fs.rmSync(path.join(DIR, s.id), { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(LIST, JSON.stringify(all.slice(-KEPT)));
}
const stat = (p: string) => fs.statSync(p, { throwIfNoEntry: false });
function filesOf(dir: string, out: string[] = []): string[] {
  if (stat(dir)?.isDirectory()) for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || out.length > 5000) continue;
    if (e.isDirectory()) filesOf(path.join(dir, e.name), out);
    else if (e.isFile()) out.push(path.join(dir, e.name));
  }
  return out;
}
const words = (v: unknown): string[] => (typeof v === "string" ? (v.length < 300 ? [v] : []) : v && typeof v === "object" ? Object.values(v).flatMap(words) : []);

/** The files made and changed by the tools of one request. */
export function undoStep(conv: string) {
  const step: Step = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, conv, end: 0, made: [], changed: [] };
  let room = ROOM;
  return {
    /** Before a tool runs: a copy of the results it may write over. Gives what to call when it is done. */
    before(args: unknown): (links: string[]) => void {
      const was = new Map(filesOf(OUT).map((p) => [p, stat(p)?.mtimeMs ?? 0] as const));
      const stems = words(args).map((s) => path.parse(s.replace(/\\/g, "/")).name.toLowerCase()).filter(Boolean);
      const copies = new Map<string, string>();
      for (const p of was.keys()) {
        if (step.made.includes(p) || step.changed.some((c) => c.path === p) || !stems.some((s) => (s.length > 2 ? path.parse(p).name.toLowerCase().startsWith(s) : path.parse(p).name.toLowerCase() === s))) continue;
        const size = stat(p)?.size ?? 0;
        if (size > room) continue;
        room -= size;
        const copy = path.join(DIR, step.id, `${step.changed.length + copies.size}_${path.basename(p)}`);
        fs.mkdirSync(path.dirname(copy), { recursive: true });
        fs.copyFileSync(p, copy);
        copies.set(p, copy);
      }
      return (links) => {
        const mine = new Set(links.map((l) => path.resolve(WORK, l)).filter((p) => p.startsWith(OUT + path.sep)));
        // A folder of results (an archive, the pages of a PDF): all that is new in it.
        const dirs = [...mine].filter((p) => path.dirname(p) !== OUT).map((p) => path.join(OUT, path.relative(OUT, p).split(path.sep)[0]) + path.sep);
        if (dirs.length) for (const p of filesOf(OUT)) if (dirs.some((d) => p.startsWith(d))) mine.add(p);
        for (const p of mine) if (!was.has(p) && stat(p)?.isFile() && !step.made.includes(p)) step.made.push(p);
        // Written over without a copy (too big): said when it is undone.
        for (const p of mine) if (was.has(p) && !copies.has(p) && stat(p)?.mtimeMs !== was.get(p) && !step.made.includes(p) && !step.changed.some((c) => c.path === p)) step.changed.push({ path: p, copy: "" });
        for (const [p, copy] of copies) {
          if (stat(p)?.mtimeMs !== was.get(p)) step.changed.push({ path: p, copy });
          else fs.rmSync(copy, { force: true }), (room += stat(p)?.size ?? 0);
        }
      };
    },
    end() {
      step.end = Date.now();
      if (step.made.length || step.changed.length) write([...read(), step]);
      else fs.rmSync(path.join(DIR, step.id), { recursive: true, force: true });
    },
  };
}

export const UNDO_RE = /^\s*(?:(?:please|pls|can you|could you|now|no|non|لا)[\s,]+)*(?:undo|revert|annuler?|annulez|d[ée]fai[st]|تراجع|الغي|ألغ|رجع|رجّع)(?:\s+(?:it|that|this|the|last|previous|change|changes|action|what you did|ça|cela|la|le|les|derni[èe]re?s?|action|modifications?|عن|هاد|هذا|ذلك|الشي|التغيير|التعديل|الأخير|كيف|كيما|ما|كان|كانت|لي|ليا)){0,5}\s*[.!]*\s*$/i;

/** Puts back the last request of the conversation. Nothing is lost: what was made waits in .nabih/undo. */
export function undoIn(conv: string, lang: string | null): string {
  const all = read(), step = all.filter((s) => s.conv === conv).pop();
  const say = (en: string, fr: string, ar: string) => (lang === "ar" ? ar : lang === "fr" ? fr : en);
  if (!step) return say("There is nothing to undo in this conversation: no file was made or changed here. The files you attach are never changed.", "Il n'y a rien à annuler dans cette conversation : aucun fichier n'y a été créé ou modifié. Les fichiers que vous joignez ne sont jamais modifiés.", "لا يوجد ما يمكن التراجع عنه في هذه المحادثة: لم يُنشأ ولم يُغيَّر أي ملف. الملفات التي ترفقها لا تتغير أبدا.");
  const out: string[] = [], back: string[] = [], left: string[] = [], bad: string[] = [];
  // Worked on by the user since then: theirs.
  const newer = (p: string) => (stat(p)?.mtimeMs ?? 0) > step.end + 1500;
  for (const p of step.made) try {
    if (!stat(p)) continue;
    if (newer(p)) { left.push(rel(p)); continue; }
    const to = path.join(DIR, "taken", step.id, path.relative(OUT, p));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(p, to);
    out.push(rel(p));
    for (let d = path.dirname(p); d !== OUT && d.startsWith(OUT) && !fs.readdirSync(d).length; d = path.dirname(d)) fs.rmdirSync(d);
  } catch { bad.push(rel(p)); }
  for (const c of step.changed) try {
    if (stat(c.path) && newer(c.path)) { left.push(rel(c.path)); continue; }
    fs.copyFileSync(c.copy, c.path);
    back.push(rel(c.path));
  } catch { bad.push(rel(c.path)); }
  if (!bad.length) write(all.filter((s) => s !== step));
  const names = (l: string[]) => `${l.slice(0, 6).map((x) => `**${x}**`).join(lang === "ar" ? "، " : ", ")}${l.length > 6 ? ` (+${l.length - 6})` : ""}`;
  return [
    out.length ? say(`Undone: ${names(out)} removed from your results.`, `Annulé : ${names(out)} retiré de vos résultats.`, `تم التراجع: أزيل ${names(out)} من النتائج.`) : "",
    back.length ? say(`Put back as before: ${names(back)}.`, `Remis comme avant : ${names(back)}.`, `أعيد كما كان: ${names(back)}.`) : "",
    left.length ? say(`Left as is, because it was changed since: ${names(left)}.`, `Laissé tel quel, car modifié depuis : ${names(left)}.`, `تُرك كما هو لأنه تغير بعد ذلك: ${names(left)}.`) : "",
    bad.length ? say(`⚠️ Not undone: ${names(bad)}. It may be open in another program (close it and say undo again), or too big to be kept.`, `⚠️ Non annulé : ${names(bad)}. Il est peut-être ouvert dans un autre programme (fermez-le puis redites « annuler »), ou trop gros pour être gardé.`, `⚠️ لم يتم التراجع عن: ${names(bad)}. قد يكون مفتوحا في برنامج آخر (أغلقه ثم أعد الطلب) أو أكبر من أن يُحفظ.`) : "",
    say("The files you attached were not changed.", "Les fichiers que vous avez joints n'ont pas été modifiés.", "الملفات التي أرفقتها لم تتغير."),
  ].filter(Boolean).join("\n\n");
}
