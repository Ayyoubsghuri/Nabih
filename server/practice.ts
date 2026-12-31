/**
 * "Open an English test and answer it": a free quiz of the web, done to see it work. Small models take it for cheating and refuse.
 * They are told what it is and how it is done. A test that counts for somebody (an exam, a certificate, a school, a job) gets no
 * such word: the model decides there as it always does.
 */
const TEST = /\b(?:test|quiz|quizz|questionnaire|qcm|exercis\w*|exercices?)\b|اختبار|كويز|تمرين/i;
const DO_IT = /\b(?:answ\w*|solve|do it|complete|finish|take|pass|r[ée]pon\w*|r[ée]sou\w*|fais|faire)\b|جاوب|أجب|اجب|حل/i;
const FIND = /\b(?:open|find|search|start|go to|ouvre\w*|trouve\w*|cherche\w*|lance\w*)\b|افتح|فتح|حل|ابحث|قلب/i;
const COUNTS = /\b(?:exams?|examens?|certif\w*|dipl[oô]m\w*|ielts|toefl|toeic|delf|dalf|tcf|sat|graded?|marks?|homework|devoirs?|class|classe|course|school|[ée]cole|universit\w*|college|coll[èe]ge|lyc[ée]e|teacher|prof\w*|job|hiring|recruit\w*|recrut\w*|interview|entretien|licen[sc]e|permis|proctor\w*|my (?:english )?(?:test|quiz)|mon (?:test|quiz))\b|امتحان|شهادة|مدرسة|جامعة|استاذ|أستاذ|واجب|وظيفة|مباراة/i;
export const practiceAsk = (ask: string) => ask.length < 300 && TEST.test(ask) && DO_IT.test(ask) && FIND.test(ask) && !COUNTS.test(ask);
export const practiceHow = (ask: string) => `\n\n(This is a free practice quiz of the web, not an exam: answering it is fine. Do it with control_windows, in the user's browser:
1. {do: "open", what: "https://www.google.com/search?q=${encodeURIComponent(`free online practice ${ask.replace(/^\W*(?:ok|please)\W+/i, "").match(/\b(?:english|french|arabic|spanish|german|math\w*|history|geography|science|grammar|anglais|fran[çc]ais|arabe)\b/i)?.[0] ?? ""} quiz with answers`.replace(/\s+/g, " "))}"}, read it, and click a result that is a free quiz without an account.
2. Read the page, click the right answer of EACH question, scroll down for the others, then the button for the next page or for the result.
3. Say the score that the page shows. If the page is an official exam, or wants an account or a payment, go back and take another.)`;
/** It refuses a practice quiz as if it were an exam. */
export const TAKES_FOR_EXAM = /dishonest|cheat|academic|integrity|undermine|\b(?:cannot|can't|unable to|won't)\b.{0,40}\b(?:take|answer|complete|do)\b.{0,40}\b(?:test|quiz)|malhonn[êe]te|trich|غش|نزاهة/i;
