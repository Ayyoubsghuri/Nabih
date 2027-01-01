/** npx tsx scripts/test-screen.ts: "write a letter" over an open mail is written in its fields, and nothing is sent. On Windows, in a real browser. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type ScreenWork, aboutWindow, fieldsOf, forScreen, forWindow, newMessage, onScreen, theirPlace, windowBehind } from "../server/screen.ts";
import { openPage, setOpener } from "../server/ownBrowser.ts";
import { WORK } from "../server/config.ts";
import { onPc, setPc } from "../server/windows.ts";

fs.mkdirSync(WORK, { recursive: true });
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
const q = { selected: false, again: false };
for (const t of ["write a letter to my landlord", "write mail to ask for a day off", "اكتب رسالة شكر", "réponds-lui que je suis d'accord", "what is on my screen", "جاوب عليه بالموافقة"]) is(`small window, for the screen: ${t}`, forScreen(t, q));
for (const t of ["write a letter in word", "play weeknd starboy", "what is the weather in Rabat", "make a pdf report", "اكتب تقرير عن الماء"]) is(`small window, not for the screen: ${t}`, !forScreen(t, q));
for (const t of ['open whatsapp and click on Sara Example and write on message telling him "hi, I write this as a test" and send it', "write hello to Sara and send it", "ouvre whatsapp et écris bonjour à Sara", "حل واتساب واكتب سلام لسارة وصيفطها"]) is(`more than writing, for the model with its hands: ${t}`, !forScreen(t, q) && !forScreen(t, { ...q, again: true }));
for (const t of ["write a letter in my gmail", "write mail in gmail use my keyboard", "écris une réponse dans mon mail"]) is(`in their own window or nowhere: ${t}`, forScreen(t, q) && theirPlace(t));
is("a letter that names no place may become a file", !theirPlace("write a letter to my landlord"));
is("a selected text is changed, not written elsewhere", !forScreen("rewrite it shorter", { ...q, selected: true }) && forScreen("write the answer here", { ...q, selected: true }));

for (const t of ["make the title bold", "what does this say", "add borders", "sum up this page", "translate it", "make a chart here", "make this word title red", "لخص ليا هادشي", "شنو مكتوب هنا", "corrige les fautes", "open comment section and write open heart", "open the comments", "write a comment nice video", "open the first video", "comment ❤️", "ouvre les commentaires", "افتح التعليقات", "كتب تعليق زوين", "open the menu"]) is(`about the window behind: ${t}`, aboutWindow(t));
for (const t of ["play weeknd starboy", "open youtube", "what is the weather in Rabat", "make a powerpoint about water", "search for laptops", "hello", "افتح يوتيوب", "اكتب ليا تقرير عن الماء", "crée une vidéo sur Fès", "remind me tomorrow", "open youtube and play the first video", "open notepad", "open the first video about cats", "make a video about comments"]) is(`about something else: ${t}`, !aboutWindow(t));
if (process.platform !== "win32") {
  const seen = (program: string, title: string) => setPc(async () => [{ do: "under", ok: true, windows: [{ id: "5", title, program, front: false }] }] as any);
  seen("winword", "Contrat.docx - Word");
  const w = await windowBehind("make the title bold");
  is("the window behind is found, and named to the model", w?.id === "5" && /Contrat\.docx/.test(forWindow(w)) && /Never ask which file/.test(forWindow(w)), w);
  is("a request for something else does not look at it", (await windowBehind("play a song")) === null);
  seen("keepass", "Passwords"); is("a safe of passwords is never looked at", (await windowBehind("what is this")) === null);
  seen("nabih", "Nabih"); is("Nabih itself is not the window", (await windowBehind("what is this")) === null);
}

const OPENS = "open chrome and open gmail and and open new composer ans write to my future self in 2028 how am i doing in new york";
is("open Gmail and write: a new message is opened, in Chrome", forScreen(OPENS, q) && newMessage(OPENS)?.always && newMessage(OPENS)?.chrome && /mail\.google\.com.*view=cm/.test(newMessage(OPENS)!.url), newMessage(OPENS));
is("in French, in Arabic, in Outlook", newMessage("ouvre gmail et écris une lettre à ma mère")?.always && newMessage("افتح الايميل واكتب رسالة شكر")?.always && /outlook/.test(newMessage("open outlook and write to Sara")?.url ?? ""));
is("in Gmail, without saying to open it: only when none is open", newMessage("write a letter in my gmail")?.always === false);
is("an answer, a file or a plain letter opens nothing", !newMessage("reply in my gmail that I agree") && !newMessage("write a letter to my landlord") && !newMessage("open word and write a letter"));
const LETTER = "Bonjour Madame,\n\nJe vous demande un jour de congé.\n\nMerci", asked: string[] = [];
let lost: string | undefined;
const work = async (model: (p: string, images: string[]) => any, ask = "write a letter") => { const w: ScreenWork = { ask, before: "", lang: "en", picture: true, online: "", say: () => {}, model: async (p, _f, _n, images) => (asked.push(p), model(p, images)) }; const told = await onScreen(w); lost = w.lost; return told; };
const number = (p: string, name: string) => Number(new RegExp(`(\\d+)\\. "${name}`).exec(p)?.[1]);

if (process.platform === "win32") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih screen ")), page = path.join(dir, "mail.html");
  fs.writeFileSync(page, `<!doctype html><meta charset=utf-8><title>Mail</title><body style="font:16px Arial"><p>Mme Alami asked: which day do you want?</p><input aria-label="Search mail"><br>
<table>${Array.from({ length: 700 }, (_, i) => `<tr><td><input type=checkbox aria-label="Choose ${i}"><td><a href="#${i}">Sender ${i}</a><td><span>Subject of mail ${i}</span><td>10:${i % 60}</tr>`).join("")}</table>
<div role=dialog aria-label="New Message" style="position:fixed;right:10px;bottom:10px;background:#fff;border:1px solid"><input role=combobox aria-label="To recipients"><br><input id=s aria-label="Subject" style="width:400px" autofocus onfocus="on=1" onblur="on=0"><div id=b contenteditable role=textbox aria-multiline=true aria-label="Message Body" style="height:200px;border:1px solid">My signature</div>
<input type=password aria-label="Code"><button onclick="sent=1">Send</button></div>
<script>let sent=0,on=document.activeElement==s?1:0;setInterval(()=>document.title="Mail "+encodeURIComponent(JSON.stringify({s:s.value,b:b.innerText,sent,on})).slice(0,440),200);onkeydown=e=>{if(e.key=="Enter")sent=1}</script>`);
  const edge = ["C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"].find((f) => fs.existsSync(f))!;
  const child = spawn(edge, [`--user-data-dir=${path.join(dir, "u")}`, "--no-first-run", "--no-default-browser-check", "--window-size=900,700", `--app=${pathToFileURL(page)}`], { stdio: "ignore" });
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
  const state = async () => { const [r] = await onPc({ steps: [{ do: "windows" }] }); const t = r.windows?.find((w) => /Mail %7B/.test(w.title))?.title ?? ""; try { return JSON.parse(decodeURIComponent(/%7B\S*/.exec(t)![0])); } catch { return { t, all: r.windows?.map((w) => w.title) }; } };
  try {
    for (let i = 0; i < 12 && (await state()).sent === undefined; i++) await wait(1000);
    const [u] = await onPc({ steps: [{ do: "under" }] });
    is("the browser is seen as the program in front", /^msedge$/i.test(u.windows?.[0]?.program ?? ""), u);
    is("the page has its cursor in the subject", (await state()).on === 1, await state());
    let pictures = 0;
    const said = await work((p, images) => ((pictures = images.length), { here: true, say: "", write: [{ field: number(p, "Message Body"), text: LETTER }, { field: number(p, "Subject"), text: "Demande de congé" }] }));
    await wait(600);
    const s = await state(), told = asked.at(-1) ?? "";
    is("the cursor is seen in the subject", /"Subject" <- THE CURSOR IS HERE/.test(told), told.slice(told.indexOf("Its fields"), told.indexOf("What it shows")));
    is("the model gets the words of the page, and no picture when they say enough", pictures === 0 && /which day do you want/.test(told), pictures);
    is("a field for a password is never offered", !/"Code"/.test(told));
    is("the subject is written", s.s === "Demande de congé", s);
    is("the letter is written above the signature", /^Bonjour Madame/.test(s.b ?? "") && /My signature/.test(s.b ?? ""), s);
    is("nothing was sent", s.sent === 0, s);
    is("the user is told", /\*\*Subject\*\*.*Nothing was sent/.test(said ?? ""), said);
    await work((p) => ({ here: true, say: "", write: [{ field: number(p, "Subject"), text: "Congé" }] }));
    await wait(600);
    is("its own text is written again, not added", (await state()).s === "Congé", await state());
  } catch (e: any) { is("no error", false, String(e?.stack ?? e)); }
  child.kill();
  // From an empty desktop: Chrome is opened on the page of a new message, for real.
  try {
    const mail = path.join(dir, "new.html");
    fs.writeFileSync(mail, fs.readFileSync(page, "utf-8").replace("<title>Mail</title>", "<title>Compose Mail - Gmail</title>").replace('title="Mail "', 'title="Compose Mail - Gmail "').replace("My signature", ""));
    // Chrome never used before shows its welcome first: on the machine of the build only, it is told that it was.
    if (process.env.CI) { const d = path.join(process.env.LOCALAPPDATA!, "Google", "Chrome", "User Data"); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, "First Run"), ""); }
    setOpener((_url, chrome) => openPage(String(pathToFileURL(mail)), chrome));
    const t0 = Date.now(), told = await work((p) => ({ here: true, say: "", write: [{ field: number(p, "Message Body"), text: LETTER }, { field: number(p, "Subject"), text: "Demande" }] }), OPENS);
    await wait(600);
    const [r] = await onPc({ steps: [{ do: "windows" }] }), title = r.windows?.find((w) => /Compose Mail/.test(w.title))?.title ?? "", s = decodeURIComponent(/%7B[^\s]*%7D/.exec(title)?.[0] ?? "");
    is(`Chrome opened, subject and letter written, nothing sent (${Math.round((Date.now() - t0) / 1000)} s)`, /Demande/.test(s) && /Bonjour Madame/.test(s) && /"sent":0/.test(s), { told, title, all: r.windows?.map((w) => `${w.program}: ${w.title.slice(0, 60)}`) });
    let came = "";
    const site = http.createServer((q, r) => ((came ||= q.url === "/?a=1&b=2" ? String(q.headers["user-agent"]) : ""), r.setHeader("content-type", "text/html"), r.end("<title>The usual browser</title>Hello"))).listen(0, "127.0.0.1");
    await new Promise((ok) => site.once("listening", ok));
    await openPage(`http://127.0.0.1:${(site.address() as any).port}/?a=1&b=2`, false);
    for (let i = 0; i < 20 && !came; i++) await wait(1000);
    await wait(4000);
    const [seen] = await onPc({ steps: [{ do: "under" }] });
    is(`a page opens in the usual browser: ${/Edg|Chrome|Firefox/.exec(came.replace(/Chrome(?=.*Edg)/, ""))?.[0]}, windows: ${seen.windows?.map((w) => `${w.program} "${w.title.slice(0, 40)}"`).join(", ")}`, /Edg|Chrome|Firefox/.test(came), came);
    site.close();
  } catch (e: any) { is("no error when opening", false, String(e?.stack ?? e)); }
} else {
  const E = (id: string, role: string, name: string, more: object = {}) => ({ id, role, name, value: "", depth: 3, off: false, enabled: true, password: false, h: 20, ...more });
  const els = [E("w", "Window", "Gmail", { depth: 0 }), E("a", "Edit", "Address and search bar", { depth: 1 }), E("d", "Document", "Inbox", { depth: 2, ro: true }), E("t", "Text", "Which day do you want?"), E("to", "ComboBox", "To"), E("s", "Edit", "Subject"), E("b", "Edit", "Message Body", { value: "My signature", h: 300 }), E("full", "Edit", "Cc", { value: "x@y.z" }), E("p", "Edit", "Code", { password: true }), E("x", "Button", "Send")];
  const f = fieldsOf("chrome", els as any, "s");
  is("the fields of the page, without the bar, the password, the button or what is filled", f.map((x) => `${x.name}:${x.way}`).join() === "To:empty,Subject:cursor,Message Body:above", f);
  const steps: any[] = [];
  let front = "chrome";
  setPc(async (a) => (steps.push(...a.steps), a.steps.map((s: any) => s.do === "under" ? { do: s.do, ok: true, windows: [{ id: "1", title: "Gmail", program: front, front: true }] } : s.do === "look" ? { do: s.do, ok: true, focus: "s", elements: els as any } : { do: s.do, ok: true, value: s.text })));
  const said = await work((p) => ({ here: true, say: "", write: [{ field: number(p, "Message Body"), text: LETTER }, { field: number(p, "Subject"), text: "Demande" }, { field: 99, text: "x" }] }));
  is("written: the cursor's field first, the letter above the signature, nothing else", steps.map((s) => `${s.do}:${s.id ?? ""}:${s.way ?? ""}`).join() === "under::,look::,put:s:cursor,put:b:above", steps);
  is("the user is told", said === "Written in: **Subject**, **Message Body**. Nothing was sent: read it, then send it yourself.", said);
  is("not about this window: the request goes on as usual", (await work(() => ({ here: false, write: [], say: "" }))) === null);
  is("a question about the screen is answered", (await work(() => ({ here: true, write: [], say: "A mail." }), "what is on my screen")) === "A mail." && !lost);
  const ASK = "write me letter to future me in in 2028 how am i doing in newyork ho things is going";
  is("a letter about anything goes in the open message, even when the model doubts", (await work((p) => ({ here: false, say: "", write: [{ field: number(p, "Message Body"), text: LETTER }] }), ASK))?.startsWith("Written in: **Message Body**") && /here: true/.test(asked.at(-1)!));
  is("a message is open and nothing could be written: it is said, no file takes its place", (await work(() => ({ here: false, write: [], say: "" }), ASK)) === null && lost === "Gmail", lost);
  const last = fieldsOf("chrome", [els[1], els[2], els[3], E("x", "Pane", "", { depth: 1 }), E("s2", "Edit", "Subject", { depth: 99, page: true })] as any, "");
  is("a field found at the end of a long page counts", last.map((x) => x.name).join() === "Subject", last);
  els.splice(5, 2);
  is("no message open: the request goes on as usual", (await work(() => ({ here: false, write: [], say: "" }), ASK)) === null && !lost, lost);
  let opened = "";
  setOpener(async (url) => { opened = url; els.push(E("s", "Edit", "Subject") as any, E("b", "Edit", "Message Body", { h: 300 }) as any); });
  const fill = (p: string) => ({ here: true, say: "", write: [{ field: number(p, "Subject"), text: "2028" }, { field: number(p, "Message Body"), text: LETTER }] });
  is("opened, then written", /Written in: \*\*Subject\*\*, \*\*Message Body/.test((await work(fill, OPENS)) ?? "") && /google/.test(opened) && /are open already/.test(asked.at(-1)!), asked.at(-1));
  opened = "";
  is("a message is open: no second one", /Written in/.test((await work(fill, "write a letter in my gmail")) ?? "") && !opened, opened);
  front = "keepass";
  is("the programs of passwords are not looked at", (await work(() => ({ here: true, write: [], say: "x" }))) === null);
}
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
