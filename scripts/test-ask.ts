/** What Nabih asks before, and what it does without a word: npx tsx scripts/test-ask.ts */
import { agreed, agreedFor, askIn, DESTROYS, goesOn, type Question } from "../server/folder.ts";
import { KEY_STRONG, RISKY } from "../server/windows.ts";
import { followUp, yesTo } from "../server/followUp.ts";
import { usesProgram } from "../server/control.ts";
import { directWeb, playsInBrowser } from "../server/toolHints.ts";
import { wholeAsk } from "../server/shopAsk.ts";
let bad = 0; const ok = (what: string, is: boolean) => { console.log(is ? "ok  " : "BAD ", what); if (!is) bad++; };
const seen: Question[] = [], run = <T>(f: () => Promise<T>, yes = true) => (seen.length = 0, askIn.run(async (q) => (goesOn(q) ? { ok: true } : (seen.push(q), { ok: yes })), f));
ok("seeing the windows goes on", (await run(() => agreedFor("windows", "w", "SEE", ""), false)) && !seen.length);
ok("a danger asks, and no is no", !(await run(() => agreed("DELETE", "", true), false)) && seen.length === 1);
ok("a key asks once, then is remembered", (await run(() => agreedFor("k", "k", "CONNECT", "", false, true))) && seen.length === 1 && (await run(() => agreedFor("k", "k", "CONNECT", "", false, true), false)) && !seen.length);
ok("a danger asks every time", (await run(() => agreedFor("d", "d", "X", "", true))) && seen.length === 1 && !(await run(() => agreedFor("d", "d", "X", "", true), false)));
ok("a question in words is asked", !goesOn({ title: "", detail: "", danger: false, words: true }));
for (const x of ["Close", "Close tab", "Delete", "Send", "Fermer", "Supprimer", "Quitter", "إغلاق", "حذف", "Pay now", "Accept transfer", "End task"]) ok(`asks before "${x}"`, RISKY.test(x));
for (const x of ["Play", "Search", "Google Chrome", "Format Cells", "Accept all cookies", "Accept cookies", "Sign in", "Share", "New tab", "I Was Never There", "Closest shop", "Bold"]) ok(`does not ask before "${x}"`, !RISKY.test(x));
for (const x of ["ctrl+w", "alt+f4", "delete", "ctrl+q", "ctrl+shift+w"]) ok(`asks before ${x}`, KEY_STRONG.test(x));
for (const x of ["enter", "ctrl+l", "ctrl+t", "ctrl+s", "tab"]) ok(`does not ask before ${x}`, !KEY_STRONG.test(x));
for (const x of ["del a.txt", "taskkill /im chrome.exe", "Stop-Process -Name chrome", "rmdir x"]) ok(`asks before ${x}`, DESTROYS.test(x));
for (const x of ["dir", "start chrome", "python a.py", "git status"]) ok(`does not ask before ${x}`, !DESTROYS.test(x));
for (const [x, yes] of [
  ['The search results are on YouTube. The top result is "I Was Never There". Would you like me to click on a specific video to play it?', "Yes"], ["Done.\n\n**Do you want me to send it?** 😊", "Yes"], ["The file report.v2.docx is ready. Should I open report.v2.docx?", "Yes"],
  ["C'est prêt. Voulez-vous que je l'envoie ?", "Oui"], ["Souhaitez-vous un tableau ?", "Oui"], ["تم الحفظ. هل تريد أن أفتح الملف؟", "نعم"], ["واش بغيتي نزيد جدول؟", "نعم"], ["Shall I go on or not?", "Yes"],
] as const) ok(`Yes / No under "${x.slice(-45)}"`, followUp(x)?.yes === yes);
for (const x of ["Which file do you want?", "Would you like a PDF or a Word file?", "How can I help you today?", "Would you like it? Tell me.", "What would you like me to do?", "هل تريد ملف PDF أو Word؟", "شنو بغيتي؟", "Voulez-vous du bleu ou du vert ?", "Do you want me to tell you which one is best and where to buy it?", "Done.", "", "`Do you want x?`\n\nDone"]) ok(`no buttons under "${x}"`, !followUp(x));
ok("a yes keeps its question", yesTo("Yes", "Ok. Should I open it?") === "Yes (Should I open it?)" && yesTo("yes and make it blue", "Should I open it?") === null && yesTo("Yes", "Done.") === null);
ok("a yes after a shop search stays with it", wholeAsk(["laptop under 3500dh in morocco", "Search (Should I search inside the sites?)"]) === wholeAsk(["laptop under 3500dh in morocco", "Search"]));
for (const [x, song] of [["open chrome and play i was never there", "i was never there"], ["Open Google Chrome and play Blinding Lights on YouTube", "Blinding Lights"], ["ouvre chrome et joue la vie en rose", "la vie en rose"], ["افتح كروم وشغل فيروز", "فيروز"]]) ok(`plays: ${x}`, directWeb(x, "")?.args.query === song && directWeb(x, "")?.name === "youtube" && !usesProgram(x));
for (const x of ["open chrome", "open chrome and go to gmail", "open vlc and play movie.mp4", "open chrome and play the first one", "open steam and play a game", "open chrome and play chess"]) ok(`not a song: ${x}`, !playsInBrowser(x));
ok("Chrome alone is still the program", usesProgram("open chrome") && usesProgram("open calculator and compute 2+2"));
{ // Told to do it: no offer in its place, and none after it
  const { isOrder, offersAtEnd, withoutOffer } = await import("../server/plainAsk.ts");
  for (const q of ["open comment section and write open heart", "can you close it", "go down", "دير weekend starboy", "مسح هاد الصف", "ferme cette page"]) ok(`told to do it: ${q}`, isOrder(q));
  for (const q of ["which windows are open", "what is this about", "hello", "yes", "واش كاين شي جديد", "comment ça va"]) ok(`asked, not told: ${q}`, !isOrder(q));
  for (const [a, b] of [["Here is the text:\n\nopen heart ❤️\n\nWould you like me to search for hearts or find images of them?", "Here is the text:\n\nopen heart ❤️"], ["The file report.v2.docx is ready. Let me know if you need anything else!", "The file report.v2.docx is ready."], ["**Done.** 😊 Do you want me to send it? 😊", "**Done.** 😊"], ["تم الحفظ. هل تريد أن أفتح الملف؟", "تم الحفظ."], ["C'est fait. N'hésitez pas si besoin.", "C'est fait."]]) ok(`an offer taken off: ${a.slice(-40)}`, offersAtEnd(a) && withoutOffer(a) === b);
  for (const a of ["Should I open the first one or the second one?", "It is 5. Which file do you want?", "It is done.", "The page says: would you like tea? No."]) ok(`stays: ${a}`, !offersAtEnd(a) && withoutOffer(a) === a);
  ok("never an empty answer", withoutOffer("Would you like me to do it?") === "Would you like me to do it?");
}
console.log(bad ? `${bad} BAD` : "all ok"); process.exit(bad ? 1 : 0);
