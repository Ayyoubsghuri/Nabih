/** What Nabih asks before it goes on, in the simple words of the user: what will be done, where, and for which request. The same on the computer and on the phone. */
type Lang = "en" | "fr" | "ar";
const cut = (t: string, n: number) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1).trim()}…` : s; };
const name = (s: string) => /"([^"]+)"/.exec(s)?.[1] ?? "";
const SAY: Record<Lang, Record<string, (a: string, b?: string) => string>> = {
  en: {
    press: (a) => `press "${a}"`, thing: () => "click something without a name", write: (a) => `write "${a}"`, enter: () => "press Enter (this sends or confirms)", close: () => "close it", erase: () => "delete what is selected", keys: (a) => `press the keys ${a}`,
    move: (a, b) => `move "${a}" to "${b}"`, draw: () => "draw", slide: (a) => `move the slider "${a}"`, in: (a, b) => `May I ${a} in ${b}?`, will: () => "What I will do:", asked: (a) => `You asked: "${a}"`, no: () => "If you say No, nothing is done.", before: (a) => `I just said: "${a}"`,
    open: (a) => `May I open ${a}?`, look: (a) => `May I look at ${a}?`, send: (a) => `May I send this email to ${a}?`, bin: (a) => `May I delete ${a} email(s)?`, mails: (a) => `May I move ${a}?`, use: (a) => `May I use ${a}?`, python: () => "May I run a small program I wrote for this?", command: () => "May I run a command on this computer?", cells: (a) => `May I change cells in ${a}?`, skill: (a) => `May I delete the skill ${a}?`, later: () => "May I do this again by myself later?", add: (a) => `May I install ${a}?`, other: (a) => `May I do this: ${a}?`,
  },
  fr: {
    press: (a) => `appuyer sur « ${a} »`, thing: () => "cliquer sur un élément sans nom", write: (a) => `écrire « ${a} »`, enter: () => "appuyer sur Entrée (cela envoie ou confirme)", close: () => "fermer la fenêtre", erase: () => "supprimer ce qui est sélectionné", keys: (a) => `appuyer sur les touches ${a}`,
    move: (a, b) => `déplacer « ${a} » vers « ${b} »`, draw: () => "dessiner", slide: (a) => `bouger le curseur « ${a} »`, in: (a, b) => `Je peux ${a} dans ${b} ?`, will: () => "Ce que je vais faire :", asked: (a) => `Vous avez demandé : « ${a} »`, no: () => "Si vous dites Non, rien n'est fait.", before: (a) => `Je viens de dire : « ${a} »`,
    open: (a) => `Je peux ouvrir ${a} ?`, look: (a) => `Je peux regarder ${a} ?`, send: (a) => `Je peux envoyer cet e-mail à ${a} ?`, bin: (a) => `Je peux supprimer ${a} e-mail(s) ?`, mails: (a) => `Je peux déplacer ${a} ?`, use: (a) => `Je peux utiliser ${a} ?`, python: () => "Je peux lancer un petit programme que j'ai écrit pour cela ?", command: () => "Je peux lancer une commande sur cet ordinateur ?", cells: (a) => `Je peux changer des cellules dans ${a} ?`, skill: (a) => `Je peux supprimer la compétence ${a} ?`, later: () => "Je peux refaire cela tout seul plus tard ?", add: (a) => `Je peux installer ${a} ?`, other: (a) => `Je peux faire ceci : ${a} ?`,
  },
  ar: {
    press: (a) => `الضغط على "${a}"`, thing: () => "الضغط على عنصر بلا اسم", write: (a) => `كتابة "${a}"`, enter: () => "الضغط على Enter (هذا يرسل أو يؤكد)", close: () => "إغلاق النافذة", erase: () => "حذف ما هو محدد", keys: (a) => `الضغط على ${a}`,
    move: (a, b) => `نقل "${a}" إلى "${b}"`, draw: () => "الرسم", slide: (a) => `تحريك "${a}"`, in: (a, b) => `هل يمكنني ${a} في ${b}؟`, will: () => "ما سأفعله:", asked: (a) => `طلبت: "${a}"`, no: () => "إذا قلت لا، لن يحدث شيء.", before: (a) => `قلت قبل قليل: "${a}"`,
    open: (a) => `هل يمكنني فتح ${a}؟`, look: (a) => `هل يمكنني النظر إلى ${a}؟`, send: (a) => `هل أرسل هذه الرسالة إلى ${a}؟`, bin: (a) => `هل أحذف ${a} من الرسائل؟`, mails: (a) => `هل أنقل ${a}؟`, use: (a) => `هل يمكنني استعمال ${a}؟`, python: () => "هل أشغّل برنامجا صغيرا كتبته لهذا؟", command: () => "هل أشغّل أمرا على هذا الحاسوب؟", cells: (a) => `هل أغيّر خلايا في ${a}؟`, skill: (a) => `هل أحذف المهارة ${a}؟`, later: () => "هل أعيد هذا بنفسي لاحقا؟", add: (a) => `هل أثبّت ${a}؟`, other: (a) => `هل أفعل هذا: ${a}؟`,
  },
};
/** One step in a window ("click Button "Send"") as people say it; "" for one that only looks. */
export function stepWords(step: string, lang: Lang = "en"): string {
  const s = SAY[lang], n = cut(name(step), 60);
  if (/^close the tab /.test(step)) return ({ en: `close the tab "${n}"`, fr: `fermer l'onglet « ${n} »`, ar: `إغلاق الصفحة "${n}"` })[lang];
  if (/^(go back a page|go on a page|load the page again|go to the tab |(play|pause|seek|speed|volume|mute|unmute|state)\b)/.test(step)) return "";
  if (/^(read|wait|scroll|take a picture|put the mouse|"|opened)/.test(step)) return "";
  if (/^(double-|right-)?click/.test(step)) return n ? s.press(n) : s.thing("");
  // What is written can hold quotes: it ends where the name of the field begins.
  const w = /^type "([\s\S]*)" in ([\s\S]*?)( and press Enter)?$/.exec(step);
  if (w) return `${s.write(cut(w[1], 140))}${w[3] ? `, ${s.enter("")}` : ""}`;
  const k = /^press (.+)$/.exec(step)?.[1];
  if (k) return /(^|\W)(alt\+f4|ctrl\+w)\b/i.test(k) ? s.close("") : /(^|, |\+)(delete|del)$/i.test(k) ? s.erase("") : /(^|, |\+)enter$/i.test(k) ? s.enter("") : s.keys(k);
  const d = /^drag ([\s\S]+) onto ([\s\S]+)$/.exec(step);
  if (d) return s.move([...d[1].matchAll(/"([^"]+)"/g)].map((m) => cut(m[1], 40)).join('", "') || "?", cut(name(d[2]), 50) || "?");
  if (/^draw /.test(step)) return s.draw("");
  return /^move /.test(step) ? s.slide(n) : step;
}
/** The window as people call it: without the name of the browser. */
const place = (t: string) => cut(t.replace(/\s[-–—]\s(Google Chrome|Microsoft.? Edge|Mozilla Firefox|Brave|Opera)$/i, "").replace(/^\(\d+\)\s*/, ""), 50);
export function plainly(q: { title: string; detail: string }, lang: Lang, request: string): { title: string; detail: string } {
  const s = SAY[lang], t = q.title, end = [request.trim() ? s.asked(cut(request, 160)) : "", s.no("")].filter(Boolean).join("\n"), told = (title: string, more = "") => ({ title, detail: [more.trim(), end].filter(Boolean).join("\n\n") });
  const w = /^USE the window "(.*)" \(([^)]*)\)$/.exec(t);
  if (w) {
    const l = q.detail.split("\n").map((x) => stepWords(x, lang)).filter(Boolean);
    // The last one is what counts: the button that sends, the key that closes.
    return l.length ? told(s.in(l.at(-1)!, place(w[1]) || w[2]), l.length > 1 ? `${s.will("")}\n${l.map((x, i) => `${i + 1}. ${x}`).join("\n")}` : "") : told(s.look(place(w[1]) || w[2]));
  }
  let m: RegExpExecArray | null;
  if ((m = /^LOOK at the (?:window|workbook) "(.*)"$/.exec(t))) return told(s.look(place(m[1])), q.detail);
  if ((m = /^SEND this message to (.*)$/.exec(t))) return told(s.send(m[1]), q.detail);
  if ((m = /^DELETE (\d+) message/.exec(t))) return told(s.bin(m[1]), q.detail);
  if ((m = /^MOVE (\d+ messages to .*)$/.exec(t))) return told(s.mails(m[1]), q.detail);
  if ((m = /^CHANGE cells in "(.*)"$/.exec(t))) return told(s.cells(m[1]), q.detail);
  if ((m = /^DELETE the skill (.*)$/.exec(t))) return told(s.skill(m[1]), q.detail);
  if ((m = /^INSTALL (.*?)(?: for Nabih)?, one time (.*)$/.exec(t))) return told(s.add(`${m[1]} ${m[2]}`), q.detail);
  if ((m = /^RUN this Python code(?:: (.*))?$/.exec(t))) return told(s.python(""), [m[1], q.detail].filter(Boolean).join("\n\n"));
  if (/^RUN\b/.test(t)) return told(s.command(""), q.detail);
  if (/^SCHEDULE|^Nabih wants to come back/.test(t)) return told(s.later(""), q.detail);
  if ((m = /^OPEN (.*)$/.exec(t))) return told(s.open(m[1]), q.detail);
  if ((m = /^USE (.*)$/.exec(t))) return told(s.use(m[1]), q.detail);
  if ((m = /^([A-Z]{3,})\b(.*)$/s.exec(t))) return told(s.other(`${m[1].toLowerCase()}${m[2]}`.trim()), q.detail);
  return { title: t, detail: [q.detail, request.trim() ? s.asked(cut(request, 160)) : ""].filter(Boolean).join("\n\n") };
}
/** "Would you like me to go on?" on a phone says nothing: with what was asked, and what was said just before. */
export function followAbout(answer: string, title: string, lang: Lang, request: string): string {
  const text = answer.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/[*_`#>|]+/g, "").replace(/\s+/g, " ").trim(), at = text.lastIndexOf(title.slice(0, 40)), before = (at > 0 ? text.slice(0, at) : "").trim().split(/(?<=[.!؟?])\s+/).slice(-2).join(" ");
  return [request.trim() ? SAY[lang].asked(cut(request, 160)) : "", before ? SAY[lang].before(before.length > 220 ? `…${before.slice(-219)}` : before) : ""].filter(Boolean).join("\n");
}
/** For the model, with a request from the small window. */
export const SMALL_ANSWER = "\n\n(I read you in a very small window over my work. What you say to me: one or two short sentences, the result first, in simple words, without a list of your steps. Longer only when I ask for a text, a list or an explanation. When I tell you to do something, do it at once and to the end: do not ask whether you should, do not suggest it, do not offer something more afterwards. Ask only what you cannot know without me, such as which of two persons; the question then says exactly what you would do next, in simple words: never only \"go on?\" or \"proceed?\".)";

/** "Open the comments and write …", "can you close it": told to do it, not asked about it. */
const ASKS = /^\W*(?:(?:and|so|ok|et|و)\W+)?(?:what|who|whose|why|when|where|which|how|is|are|was|were|does|did|do (?:you|i|we|they)|am i|should|comment|pourquoi|quel(?:le)?s?|qui|quand|o[uù]|combien|est-ce|qu'|que |c'est quoi|شنو|شكون|علاش|كيفاش|فين|فوقاش|شحال|ماذا|ما هو|ما هي|من هو|كيف|لماذا|متى|أين|كم|هل|واش)(?!\p{L})/iu;
const GREETS = /^\W*(?:hi|hello|hey|thanks?|thank you|bonjour|salut|merci|سلام|السلام|مرحبا|شكرا|yes|no|ok(?:ay)?|oui|non|نعم|لا|واخا)\W*(?:\p{L}+\W*)?$/iu;
export const isOrder = (ask: string) => { const t = ask.replace(/<text>[\s\S]*<\/text>/g, " ").trim(); return t.length > 3 && !ASKS.test(t) && !GREETS.test(t); };
/** The last sentence offers to do something, or something more. A real choice ("the first or the second?") is not that. */
const OFFERS = /^(?:(?:so|also|or|and|alors|و)\W+)?(?:(?:would you like|do you want|want|voulez-vous|veux-tu|souhaitez-vous) (?:me|que je)\b|would you like (?:to|a|an|some|help)\b|(?:shall|should|may|can) i\b|dois-je\b|puis-je\b|let me know\b|if you(?:'d| would)? (?:like|want|need|prefer)\b|feel free\b|i can also\b|you can also\b|is there anything\b|n'h[ée]sitez\b|si vous (?:le )?(?:voulez|souhaitez)\b|dites-moi si\b|هل (?:تريد|ترغب|تود)|أخبرني (?:إذا|إن)|إذا (?:أردت|كنت ترغب|رغبت)|يمكنني أيضا|واش (?:بغيتي|نبدا|نكمل))/i;
const PICKS = /^(?:shall|should|may|can) i\b.*\bor\b(?! not\b)|\b(?:which|who|whose)\b/i;
const ends = (answer: string) => {
  const t = answer.replace(/[\s*_\p{Extended_Pictographic}\uFE0F\u200d]+$/u, "");
  let from = t.lastIndexOf("\n") + 1;
  for (const x of t.slice(from).matchAll(/[.!?؟…][\s*_"”»\p{Extended_Pictographic}\uFE0F]*\s+(?=\S)/gu)) from = Math.max(from, t.lastIndexOf("\n") + 1 + x.index + x[0].length);
  return t && { from, last: t.slice(from).replace(/^[^\p{L}\p{N}]+/u, "").replace(/[’]/g, "'") };
};
export const offersAtEnd = (answer: string) => { const e = ends(answer); return Boolean(e && OFFERS.test(e.last) && !PICKS.test(e.last)); };
/** The answer without what it offers at its end. */
export function withoutOffer(answer: string): string {
  let t = answer;
  for (let n = 0; n < 3 && offersAtEnd(t); n++) { const left = t.slice(0, (ends(t) as { from: number }).from).replace(/\s+(?:[-*_#]+\s*)?$/, ""); if (!left.trim()) return t; t = left; }
  return t;
}
