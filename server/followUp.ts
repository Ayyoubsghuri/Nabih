/** An answer that ends with a question to say yes or no to: the window, the small window and the phone show the two buttons. */
export interface FollowUp { title: string; yes: string; no: string }
const EN = /^(?:(?:so|also|or|and),? )?(?:would you (?:like|want|prefer)|do you (?:want|need|wish)|should i\b|shall i\b|(?:can|could|may) i\b|want me to|ready to|is (?:that|this|it) (?:ok|okay|fine|correct|right|good)|does (?:that|this|it) (?:look|sound|work)|are you sure)/i;
const FR = /^(?:voulez-vous|veux-tu|souhaitez-vous|souhaites-tu|d[ée]sirez-vous|dois-je|puis-je|est-ce que (?:je|tu veux|vous voulez|vous souhaitez|c'est (?:bon|correct))|(?:tu veux|vous voulez) que|[êe]tes-vous s[ûu]r|es-tu s[ûu]r)/i;
const AR = /^(?:و)?(?:هل|واش|أ?تريد|أ?تود|بغيتي|بغيت[ِي]?ني|أأ|نبدأ|نكمل|نكمّل)/;
/** Two things to choose from, or something to name: a yes would say nothing. */
const CHOICE = /\bor\b(?! not\b)|\bou\b(?! (?:non|pas)\b)|(?:^|\s)(?:أو|أم|ولا)\s(?!لا)|\b(?:which|what|who|whose|where|when|how (?:many|much|long|should)|quel(?:le)?s?|lequel|laquelle|combien|comment|o[uù])\b|(?:^|\s)(?:أي|ماذا|ما هو|ما هي|كم|متى|أين|شنو|شمن|فين|شحال)\s/i;

export function followUp(answer: string): FollowUp | null {
  const text = answer.replace(/```[\s\S]*?(?:```|$)/g, " ").replace(/[*_`#>]+/g, "").trim();
  const line = text.split("\n").at(-1)!.trim().replace(/[\s\p{Extended_Pictographic}\uFE0F]+$/u, "");
  if (!/[?؟]$/.test(line)) return null;
  // The last sentence. A point inside a name or a number (report.docx, 3.5) does not end one.
  const title = line.split(/(?<=[.!?؟:…])\s+/).at(-1)!.replace(/^[-•\d.)\s]+/, "").trim();
  if (title.length < 6 || title.length > 300 || CHOICE.test(title)) return null;
  return EN.test(title) ? { title, yes: "Yes", no: "No" } : FR.test(title) ? { title, yes: "Oui", no: "Non" } : AR.test(title) ? { title, yes: "نعم", no: "لا" } : null;
}
/** "I have added borders", "Les bordures ont été ajoutées", "تمت إضافة الحدود": it says that something was changed. */
export const saysChanged = (t: string) => /\b(?:i|we)(?:'ve| have)?(?: just| now)? (?:added|applied|changed|formatted|put|set|inserted|removed|sorted|highlighted|updated|made|coloured|colored|drawn|drew)\b|\b(?:has|have) been (?:\w+ly )?(?:added|applied|changed|formatted|inserted|removed|sorted|highlighted|updated|set|drawn)\b|\b(?:are|is|were|was|now) (?:now |successfully )?(?:added|applied|bordered|formatted|updated)\b|^\W*(?:done|borders added|added|applied)\b|\bj'ai (?:bien )?(?:ajout|appliqu|chang|modifi|mis|ins[ée]r|supprim|tri|surlign)|\b(?:a|ont) [ée]t[ée] (?:bien )?(?:ajout|appliqu|chang|modifi|mis|ins[ée]r|supprim|tri)|^\W*(?:c'est fait|fait)\b|تمت? (?:إضافة|اضافة|تطبيق|تغيير|تعديل|تنسيق|حذف|ترتيب|تلوين)|(?:أضفت|اضفت|زدت|طبقت|غيرت|عدلت|قمت ب)/im.test(t.replace(/[’]/g, "'"));
/** The same for what hands do in a window: "I have clicked the button", "j'ai dessiné", "لقد رسمت". Said without a step, it is not believed. */
export const saysDone = (t: string) => saysChanged(t) || /\b(?:i|we)(?:'ve| have)?(?: just| now| successfully)? (?:clicked|selected|typed|written|wrote|filled|opened|closed|pressed|played|paused|painted|sketched|coloured|colored|drew|placed|pasted|moved|dragged|deleted|renamed|saved|sent|posted|created|started|stopped|turned|switched|scrolled|chosen|chose|picked|completed|finished)\b|\bj'ai (?:bien )?(?:dessin|cliqu|s[ée]lectionn|[ée]crit|rempli|ouvert|ferm|lanc|envoy|cr[ée][ée]|coll|d[ée]plac|enregistr|termin|trac)|(?<!\p{L})(?:لقد |قمت ب)?(?:رسمت|كتبت|ضغطت|فتحت|أغلقت|ارسلت|أرسلت|شغلت|اخترت|ملأت|لصقت|أنشأت|حفظت)(?!\p{L})/imu.test(t.replace(/[’]/g, "'"));
/** "Yes" alone, after such a question: with the question, a small model and the choice of the tools know what is meant. */
export function yesTo(said: string, before: string): string | null {
  const f = /^\s*(?:yes|yeah|yep|ok|okay|sure|oui|d'accord|نعم|ايه|إيه|اه|أجل|واخا)(?: please| stp| svp| s'il te pla[iî]t)?\s*[.!]*\s*$/i.test(said) ? followUp(before) : null;
  return f && `${said.trim()} (${f.title})`;
}
