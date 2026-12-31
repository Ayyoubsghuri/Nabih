/** npx tsx scripts/test-plain.ts: a yes or a no is asked in simple words. */
import { followUp } from "../server/followUp.ts";
import { followAbout, plainly, stepWords } from "../server/plainAsk.ts";
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
const send = { title: 'USE the window "(3) Chats of Sara - Google Chrome" (chrome)', detail: 'read what it shows\ntype "hello "you" there" in Edit "Type a message"\nclick Button "Send"' };
let q = plainly(send, "en", "write hello to Sara and send it");
is("a button that sends", q.title === 'May I press "Send" in Chats of Sara?', q);
is("  with the steps, the request, and what No does", /1\. write "hello "you" there"\n2\. press "Send"/.test(q.detail) && /You asked: "write hello to Sara/.test(q.detail) && /No, nothing is done/.test(q.detail) && !/read what/.test(q.detail), q);
is("in French and in Arabic", /^Je peux appuyer sur « Send »/.test(plainly(send, "fr", "x").title) && /^هل يمكنني الضغط على "Send"/.test(plainly(send, "ar", "x").title));
for (const [t, w] of [["SEND this message to sara@example.com", "May I send this email to sara@example.com?"], ["DELETE 3 message(s)", "May I delete 3 email(s)?"], ['CHANGE cells in "Book1.xlsx"', "May I change cells in Book1.xlsx?"], ["SIGN IN to Shop in your browser", "May I do this: sign IN to Shop in your browser?"], ["RUN this Python code: count the rows", "May I run a small program I wrote for this?"]]) is(t, plainly({ title: t, detail: "x" }, "en", "").title.toLowerCase() === w.toLowerCase(), plainly({ title: t, detail: "x" }, "en", ""));
is("a question already in words stays", plainly({ title: "Send a form to a.com?", detail: "d" }, "en", "").title === "Send a form to a.com?");
is("steps in words", stepWords('drag Text "Card one", Text "Two" onto List "Done"') === 'move "Card one", "Two" to "Done"' && stepWords('type "hi" in Edit "To" and press Enter').startsWith('write "hi", press Enter') && stepWords("read what it shows") === "");
const a = "I wrote the letter in the document. The date is still missing. Would you like me to go on?", f = followUp(a)!;
is("a question at the end says what it is about", /You asked: "write a letter"/.test(followAbout(a, f.title, "en", "write a letter")) && /I just said: "I wrote the letter in the document\. The date is still missing\."/.test(followAbout(a, f.title, "en", "write a letter")), followAbout(a, f.title, "en", "write a letter"));
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
