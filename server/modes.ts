/**
 * How a request of the main window is worked on, chosen under the message:
 * goal: a list, gone on with until every line of it is met; night: one long task with a time limit and nobody to ask;
 * voice: spoken and heard. Nothing said (chat): as always.
 */
import type { Question } from "./folder.ts";
import type { Review } from "./reviewer.ts";

export type Mode = "goal" | "night" | "voice";
export const modeOf = (m: unknown): Mode | null => (m === "goal" || m === "night" || m === "voice" ? m : null);

/** The lines of the list, as the user wrote them. */
export const itemsOf = (said: string): string[] =>
  said.split(/\n+|\s*[;؛]\s*/).map((l) => l.replace(/^\s*(?:\[[ xX✓]?\]|\d{1,2}\s*[.)\-:]|[-*•–])\s*/, "").trim()).filter((l) => /[\p{L}\p{N}]/u.test(l)).slice(0, 40);

export const goalNote = (items: string[]) => `\n\n(GOAL: work until EVERY line of this list is met, one after another, with your tools. An automatic check reads your results after each round and sends you back for what is missing.\n${items.map((p, i) => `${i + 1}. ${p}`).join("\n")}\nDo not ask whether to go on. If a line really cannot be met, do the others and say which one and why.)`;
export const nightNote = (hours: number) => `\n\n(LONG TASK: you work alone, up to ${hours} hour${hours === 1 ? "" : "s"}, and nobody is there to answer. Do not ask anything: decide what is most sensible, go on until the task is really finished, and check your results. What deletes, sends, pays or closes something is refused while the user is away: leave it, go on with the rest, and say it at the end. Save what you make in files as you go.)`;
export const VOICE_NOTE = "\n\n(This is a SPOKEN conversation: the user talks and your answer is read aloud by Nabih. Answer in the language the user speaks, but when they speak Darija or any other Arabic dialect answer in clear, correct standard Arabic (الفصحى), with no word of dialect. Answer in one to three short sentences of plain speech: no list, no table, no markdown, no address, no emoji. If a tool is needed, use it, then say only the result. Do not call speak.)";

/** Rounds of work and check, at most. */
export const ROUNDS: Record<"goal" | "night", number> = { goal: 10, night: 40 };
/** The checks in a row that find the same things missing before it gives up. */
export const SAME = 3;

export class Watch {
  readonly started = Date.now();
  /** What waited for the user and was left. */
  readonly needs: string[] = [];
  private ctl = new AbortController();
  private timer?: ReturnType<typeof setInterval>;
  /** Why it was stopped before the end. */
  over: "" | "time" | "tokens" = "";
  constructor(readonly hours: number, readonly tokens: number, private used: () => number) {}
  get signal() { return this.ctl.signal; }
  start(every = 2000) {
    this.timer = setInterval(() => this.look(), every);
    return this;
  }
  look(): boolean {
    if (!this.over) this.over = Date.now() - this.started >= this.hours * 3600_000 ? "time" : this.tokens && this.used() >= this.tokens ? "tokens" : "";
    if (this.over && !this.ctl.signal.aborted) this.ctl.abort();
    return Boolean(this.over);
  }
  end() { clearInterval(this.timer); }
  /** Nobody is asked: what goes on by itself goes on, the rest is left and told in the morning. */
  answer(q: Question, goes: boolean): { ok: boolean } {
    if (goes) return { ok: true };
    const line = q.title.replace(/\s+/g, " ").trim().slice(0, 200);
    if (line && !this.needs.includes(line)) this.needs.push(line);
    return { ok: false };
  }
}
/** The hours asked for: a quarter of an hour to a day. */
export const hoursOf = (v: unknown) => Math.min(24, Math.max(0.25, Number(v) || 8));
export const tokensOf = (v: unknown) => Math.max(0, Math.trunc(Number(v) || 0));

const SAY = {
  en: { met: "All of it is met", some: (n: number, of: number) => `${n} of ${of} met`, left: "Still wrong", not: "Not checked: the check gave no answer", time: "Stopped: the time limit was reached", tokens: "Stopped: the token limit was reached", needs: "Needs you (left, because you were away)", stuck: "Stopped: the last rounds brought nothing new" },
  fr: { met: "Tout est atteint", some: (n: number, of: number) => `${n} sur ${of} atteints`, left: "Reste à corriger", not: "Non vérifié : la vérification n'a pas répondu", time: "Arrêté : la limite de temps est atteinte", tokens: "Arrêté : la limite de jetons est atteinte", needs: "À vous de décider (laissé, car vous étiez absent)", stuck: "Arrêté : les derniers tours n'ont rien apporté" },
  ar: { met: "تحقق كل ما في القائمة", some: (n: number, of: number) => `تحقق ${n} من ${of}`, left: "ما زال يحتاج إلى تصحيح", not: "لم يتم التحقق: لم يصل جواب من المراجعة", time: "توقف العمل: انتهى الوقت المحدد", tokens: "توقف العمل: بلغ الحد الأقصى للرموز", needs: "يحتاج إلى قرارك (تُرك لأنك غائب)", stuck: "توقف العمل: لم تأت الجولات الأخيرة بجديد" },
};
/** Under the answer: what is met and what is not, as the last check saw it, never as the model claims it. */
export function ending(o: { mode: "goal" | "night"; items: string[]; review: Review | null; stuck: boolean; watch: Watch | null; lang: string }): string {
  const w = SAY[(o.lang in SAY ? o.lang : "en") as keyof typeof SAY], out: string[] = [];
  if (o.watch?.over) out.push(`**${w[o.watch.over]}**`);
  else if (o.stuck) out.push(`**${w.stuck}**`);
  const seen = o.review?.asked?.length ? o.review.asked : o.review?.verdict === "pass" ? o.items.map((part) => ({ part, done: true, note: "" })) : (o.review?.fixes ?? []).slice(0, 12).map((part) => ({ part, done: false, note: "" }));
  if (seen.length) {
    const met = seen.filter((s) => s.done).length;
    if (o.mode === "goal" || met < seen.length) out.push(`**${met === seen.length ? w.met : o.review?.asked?.length ? w.some(met, seen.length) : w.left}**\n${seen.map((s) => `- ${s.done ? "✅" : "❌"} ${s.part}${!s.done && s.note ? ` (${s.note})` : ""}`).join("\n")}`);
  } else out.push(`*${w.not}*`);
  if (o.watch?.needs.length) out.push(`**${w.needs}**\n${o.watch.needs.map((n) => `- ${n}`).join("\n")}`);
  return out.length ? `\n\n${out.join("\n\n")}` : "";
}
