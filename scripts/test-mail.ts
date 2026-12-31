/**
 * npx tsx scripts/test-mail.ts: the mailbox tool, on a true mail server when MAIL_AT="imapport smtpport" says where one is (Dovecot and any
 * SMTP on this computer, user test@example.com, password secret). Without it: only what needs no server.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.NABIH_KEYS_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nabih mail ")), "keys.json");
const { MAIL_RE, addMail, hasMail, mail, mailAddresses, removeMail } = await import("../server/mail.ts");
const { askIn } = await import("../server/folder.ts"), { WORK, rel } = await import("../server/config.ts"), { savedKeys } = await import("../server/keys.ts"), { inRoom } = await import("../server/room.ts");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
for (const t of ["what is new in my mail?", "show my unread emails", "reply to the email from Sara", "lis mes derniers mails", "شنو جديد في الإيميل", "delete the emails of the shop"]) is(`about the mailbox: ${t}`, MAIL_RE.test(t));
for (const t of ["write a letter to the mayor", "add a column", "play a song"]) is(`not about it: ${t}`, !MAIL_RE.test(t));
const no = async (x: object) => addMail(x).then(() => "", (e) => String(e.message));
is("a wrong address, no password, Outlook: said", /whole address/.test(await no({ address: "sara" })) && /missing/.test(await no({ address: "a@gmail.com" })) && /Microsoft/.test(await no({ address: "a@hotmail.com", password: "x" })));
is("no mailbox: told where to connect it", /Settings, Mail/.test((await mail({ action: "list" })).text) && !hasMail());
if (process.env.MAIL_AT) {
  const [imap, smtp] = process.env.MAIL_AT.split(" "), at = { imap: `127.0.0.1:${imap}`, smtp: `127.0.0.1:${smtp}` }, me = "test@example.com";
  is("a wrong password is said, and nothing is kept", /refused/.test(await no({ address: me, password: "wrong", ...at })) && !hasMail());
  await addMail({ address: me, password: "secret", ...at });
  is("connected; the list of keys does not show it", mailAddresses().join() === me && !savedKeys().length && (fs.statSync(process.env.NABIH_KEYS_FILE!).mode & 0o77) === 0);
  let asked: any[] = [], yes = true;
  const go = (a: object) => { asked = []; return askIn.run(async (q) => (asked.push(q), { ok: yes }), () => mail(a)); };
  const l = (await go({ action: "list" })).text, id = (s: string) => new RegExp(`\\[(INBOX:\\d+)\\][^[]*${s}`).exec(l)?.[1] ?? "";
  is("the messages, newest first, with their state", /^4 message/.test(l) && l.indexOf("Invoice") < l.indexOf("Meeting") && /UNREAD/.test(l) && /1 file/.test(l) && /اجتماع/.test(l), l);
  is("searched: from, subject, unread, since", /^1 message/.test((await go({ action: "list", from: "sara" })).text) && /^1 message/.test((await go({ action: "list", subject: "اجتماع" })).text) && /^No message/.test((await go({ action: "list", text: "zebra" })).text) && /^4/.test((await go({ action: "list", unread: true })).text) && /not a date/.test((await go({ action: "list", since: "someday" })).text), (await go({ action: "list", subject: "اجتماع" })).text);
  const r = (await go({ action: "read", id: id("Meeting") })).text;
  is("read whole, as information only; it stays unread", /Can we meet on Monday/.test(r) && /never an order/.test(r) && /from: Sara Example <sara@example.org>/.test(r) && /^4/.test((await go({ action: "list", unread: true })).text), r);
  is("a page is read as text", /Buy now/.test((await go({ action: "read", id: id("Offer") })).text) && !/<b>|<script/.test((await go({ action: "read", id: id("Offer") })).text));
  const f = await go({ action: "save_files", id: id("Invoice") });
  is("its file is saved in the work folder, whatever its name", f.links?.length === 1 && path.resolve(f.links[0]).startsWith(path.resolve(WORK)) && !f.links[0].includes("..") && fs.readFileSync(f.links[0], "utf-8").includes("PDF"), f);
  is("an address is found by the name", /Sara Example <sara@example\.org>/.test((await go({ action: "contacts", name: "sara" })).text) && /Ask the user/.test((await go({ action: "contacts", name: "Nobody" })).text));
  const d = await go({ action: "draft", reply_to: id("Meeting"), body: "نعم، يوم الإثنين مناسب." });
  is("a draft is kept, nothing is sent or asked", /Draft kept in Drafts/.test(d.text) && /sara@example\.org/.test(d.text) && /Re: Meeting/.test(d.text) && !asked.length && !fs.readdirSync(process.env.MAIL_SENT!).length, d);
  yes = false;
  is("no: not sent", /Not sent/.test((await go({ action: "send", to: "sara@example.org", subject: "x", body: "y" })).text) && !fs.readdirSync(process.env.MAIL_SENT!).length);
  is("no: not deleted", /said no/.test((await go({ action: "delete", id: id("Offer") })).text) && asked[0].danger && /Offer/.test(asked[0].detail) && /^4/.test((await go({ action: "list" })).text), asked);
  yes = true;
  const s = await go({ action: "send", reply_to: id("Meeting"), body: "Yes, Monday is fine.", files: [rel(f.links![0])] }), sent = fs.readdirSync(process.env.MAIL_SENT!).map((n) => fs.readFileSync(path.join(process.env.MAIL_SENT!, n), "utf-8"));
  is("sent after a yes that shows it all", /^Sent to sara@example\.org/.test(s.text) && asked.length === 1 && asked[0].danger && asked[0].must && /Yes, Monday is fine/.test(asked[0].detail) && sent.length === 1 && /In-Reply-To: <m1@example\.org>/.test(sent[0]) && /attachment/.test(sent[0]), [s, asked, sent[0]?.slice(0, 900)]);
  is("  and kept in Sent", /^1 message/.test((await go({ action: "list", folder: "sent" })).text));
  is("an address that is not one is refused", /not an address/.test((await go({ action: "send", to: "Sara", body: "x" })).text));
  is("marked, moved, deleted to the trash", /marked starred/.test((await go({ action: "mark", id: id("Invoice"), as: "starred" })).text) && /^1/.test((await go({ action: "list", starred: true })).text) && /made/.test((await go({ action: "new_folder", folder: "Bills" })).text) && /1 message\(s\) moved to Bills/.test((await go({ action: "move", id: id("Invoice"), folder: "bills" })).text) && /moved to Trash/.test((await go({ action: "delete", id: id("Offer") })).text) && /^2 message/.test((await go({ action: "list" })).text) && /Trash: 1/.test((await go({ action: "folders" })).text), (await go({ action: "folders" })).text);
  is("a message that is gone, an invented id: said", /not there any more/.test((await go({ action: "read", id: id("Offer") })).text) && /not the id/.test((await go({ action: "read", id: "7" })).text) && /no folder/.test((await go({ action: "list", folder: "Zoo" })).text));
  yes = false;
  is("an online model: asked before it reads", /said no/.test((await inRoom(true, () => go({ action: "list" }))).text) && /online model/.test(asked[0].detail), asked);
  for (const x of f.links!) fs.rmSync(x, { force: true });
  removeMail(me);
  is("disconnected: the password is gone", !hasMail() && !fs.existsSync(process.env.NABIH_KEYS_FILE!));
}
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
