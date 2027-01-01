/** npx tsx scripts/test-small-window.ts: what is said in the small window is about the window open behind it: it is read first, and never asked for. */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

process.env.NABIH_WORK_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "nabih small "));
process.env.NABIH_APPS_DIR = path.join(process.env.NABIH_WORK_DIR, "apps");
let checks: object[] = [], looksAt: string[] = [], answers: string[] = [], asked: any[] = [], next: Array<[string, object]> = [];
const model = http.createServer(async (req, res) => {
  let b = "";
  for await (const c of req) b += c;
  if (req.url === "/api/tags") return void res.end(JSON.stringify({ models: [{ name: "small:1b", size: 1, details: {} }] }));
  if (req.url === "/api/show") return void res.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (req.url !== "/api/chat") return void res.end("{}");
  const q = JSON.parse(b);
  asked.push(q);
  const call = q.tools?.length ? next.shift() : undefined;
  if (call) return void res.end(`${JSON.stringify({ message: { role: "assistant", content: "", tool_calls: [{ function: { name: call[0], arguments: call[1] } }] }, done: true })}\n`);
  res.end(`${JSON.stringify({ message: { role: "assistant", content: q.format ? (/You check a work/.test(b) ? (looksAt.push(q.messages[0].content), JSON.stringify(checks.shift() ?? { asked: [{ part: "all", seen: "it", done: true }], next: "" })) : "{}") : (q.tools?.length ? answers.shift() : undefined) ?? "It is a contract for a shop." }, done: true })}\n`);
});
await new Promise<void>((ok) => model.listen(0, "127.0.0.1", ok));
process.env.OLLAMA_HOST = `http://127.0.0.1:${(model.address() as any).port}`;
const { startServer } = await import("../server/app.ts"), { setPc } = await import("../server/windows.ts");
// On another system the tool for the windows is not in the list: here it is, as on Windows.
const { TOOL_DECLARATIONS } = await import("../server/tools.ts"), { WINDOW_CONTROL } = await import("../server/control.ts");
if (process.platform !== "win32") TOOL_DECLARATIONS.push(...WINDOW_CONTROL);
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1500)}`); if (!ok) bad++; };
const win = { id: "5", title: "Contrat.docx - Word", program: "winword", front: true };
let opened: string[] = [], tubeIs = "", looked = 0, plays: string[] = [], playing = 1;
setPc(async (a) => a.steps.map((s) => s.do === "full" ? (plays.push(`full ${s.key} ${s.off}`), { do: "full", ok: true, count: 1 }) : s.do === "media" ? (plays.push(`${s.what}${s.value ?? ""}`), { do: "media", ok: true, count: playing }) : (s.do === "under" || s.do === "windows" ? { do: String(s.do), ok: true, windows: opened.length && tubeIs ? [{ id: "9", title: `${tubeIs} - YouTube - Google Chrome`, program: "chrome", front: true }, win] : [win], own: [] } : (looked++, { do: String(s.do), ok: true, title: win.title, elements: [{ id: "a", role: "Document", name: "Contrat", value: "Shop lease, 12 months", depth: 0, off: false, enabled: true, password: false }] }))));
const port = await startServer({ port: 0 } as any);
const { createCanvas } = await import("@napi-rs/canvas");
Object.defineProperty(process, "platform", { value: "win32" });
async function say(content: string, quick = true, talk: { session: string; before: object[] } | null = null) {
  asked = []; looked = 0;
  const res = await fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: [...(talk?.before ?? []), { role: "user", content }], quick, session: talk?.session ?? `s${Math.random()}`, settings: { model: "small:1b" } }), signal: AbortSignal.timeout(40_000) });
  const reader = res.body!.getReader(), dec = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
    // The user says yes to the look.
    for (const m of text.matchAll(/data: (\{"type":"confirm".*\})\n/g)) void fetch(`http://127.0.0.1:${port}/api/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: JSON.parse(m[1]).id, ok: true, always: true }) }).catch(() => {});
  }
  const last = [...asked].reverse().find((q: any) => !q.format && q.messages.length > 1);
  return { text, sent: JSON.stringify(last?.messages ?? []), tools: (last?.tools ?? []).map((t: any) => t.function.name) as string[] };
}
let r = await say("what is this about");
is("the open window is read before the model answers", looked > 0 && /Shop lease, 12 months/.test(r.sent), [looked, r.sent.slice(-900), r.text.slice(-600)]);
is("the model knows which window it is, and may use it", /Contrat\.docx - Word/.test(r.sent) && /Never ask which file/.test(r.sent) && r.tools.includes("control_windows"), r.tools);
is("the user gets the answer", /contract/.test(r.text), r.text.slice(-400));
r = await say("make the title bold");
is("a work is for that window too", looked > 0 && /do the work IN it/.test(r.sent), r.sent.slice(-600));
const OWN = /^(edit_|create_|read_(excel|document)|write_|list_files|find_files|file_|merge_|open_in_studio|run_code)/;
is("it has the hands for the window, none of Nabih's own file tools", r.tools.includes("control_windows") && !r.tools.some((n) => OWN.test(n)), r.tools);
for (const q of ["add borders to the table", "correct the mistakes in this letter", "زيد عمود ف الجدول", "remplis ce formulaire", "add a chart to this"]) {
  r = await say(q);
  is(`only the window: ${q}`, r.tools.includes("control_windows") && !r.tools.some((n) => OWN.test(n)), r.tools);
}
r = await say("merge all my pdfs in the folder");
is("files on the disk: Nabih's own tools stay", r.tools.some((n) => OWN.test(n) || n === "pdf_tools"), r.tools);
r = await say("add borders to the table", false);
is("the main window keeps all the tools", r.tools.some((n) => OWN.test(n)), r.tools);
r = await say("see waht excel im opening in windiws and use that");
is("no Excel is open: it says what it sees, never that it has no access", /do not see an Excel file open/.test(r.text) && /Contrat\.docx/.test(r.text) && !asked.some((q) => q.tools?.length), r.text.slice(-500));
r = await say("make an excel of the 12 months");
is("a new Excel file is made as before", !/do not see an Excel/.test(r.text), r.text.slice(-300));
r = await say("what is the capital of France", false);
is("in the main window nothing of the screen is looked at", !looked && !/Shop lease/.test(r.sent), looked);
r = await say("hello");
is("a greeting looks at nothing", !looked, looked);
// ---- In front of the user, never in the side panel
const { setOpener } = await import("../server/ownBrowser.ts"), { setFileOpener } = await import("../server/inFront.ts");
let files: string[] = [];
setOpener(async (url) => void opened.push(url));
setFileOpener(async (f) => (files.push(f), ""));
const clear = () => { opened = []; files = []; plays = []; };
for (const q of ["play blinding lights on youtube", "open youtube and play blinding lights", "شغل ليا أغنية ديال نعمان لحلو ف يوتيوب"]) {
  clear();
  next = [["youtube", { action: "play", query: "blinding lights" }], ["youtube", { action: "play", query: "blinding lights official" }]];
  r = await say(q);
  is(`one song, in the user's own browser: ${q}`, opened.length === 1 && /youtube\.com\/(watch|results)/.test(opened[0]), opened);
  is("  what played before stops first, and nothing is asked", plays.includes("pause") && !/"type":"confirm"/.test(r.text), [plays, r.text.slice(0, 500)]);
}
next = [];
for (const q of ["open hespress.com", "search on youtube for coffee"]) { clear(); r = await say(q); is(`in front: ${q}`, opened.length === 1, [opened, r.text.slice(-500)]); }
clear();
next = [["browser_do", { steps: [{ do: "scroll" }] }], ["web_scrape", { search: "x" }]];
r = await say("play something nice");
is("Nabih's own browser is not offered, and refused when it is called", !r.tools.some((n) => /^(browser_do|browser_look|web_scrape|open_in_studio|board|automate_browser)$/.test(n)) && /not used from the small window/.test(r.text), r.tools);
next = [];
for (const [q, w] of [["pause", "pause"], ["next song", "next"], ["louder", "volume+20"], ["resume", "play"], ["حبس", "pause"]]) { clear(); r = await say(q); is(`what plays on the computer: ${q}`, plays[0] === w && !asked.length, [plays, asked.length]); }
clear(); playing = 0;
r = await say("pause");
is("nothing plays that Windows knows of: the model looks at the window", asked.length > 0 && r.tools.includes("control_windows"), r.tools);
clear();
next = [["create_spreadsheet", { name: "months.xlsx", columns: ["Month", "Amount"], rows: [["January", 5]] }]];
r = await say("make an excel file with January 5");
is("the file that was made opens in its own program", files.length === 1 && /months\.xlsx$/.test(files[0]), [files, r.text.slice(-600)]);
clear(); next = [];
const got = async (p: string) => (await (await fetch(`http://127.0.0.1:${port}/api/quick/open`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: p }) })).json()).ok;
is("a file is opened from its button, a program never is", (await got("resultats/months.xlsx")) === true && (await got("a.exe")) === false && (await got("a.bat")) === false && files.length === 1, files);
clear();
next = [["create_spreadsheet", { name: "main.xlsx", columns: ["Month", "Amount"], rows: [["January", 5]] }]];
await say("make an excel file with January 5", false);
is("in the main window the side panel stays as it is", !files.length && !opened.length, files);
// ---- Done to the end, never given back to the user
const { fullAsk, playAsk, splitFull } = await import("../server/inFront.ts"), { setFinder } = await import("../server/ownBrowser.ts");
for (const [q, want] of [["open youtube and play the weeknd starboy and put it in full screen", "the weeknd starboy"], ["open youtube search for the weeknd starboy and play it fullscreen", "the weeknd starboy"], ["go to youtube, search for the weeknd starboy, play the first official video", "the weeknd starboy"], ["open chrome and go to youtube and play starboy", "starboy"], ["play starboy full screen", "starboy"], ["play starboy on youtube fullscreen", "starboy"], ["ouvre youtube et mets la chanson starboy en plein écran", "la chanson starboy"], ["افتح يوتيوب و شغل ستاربوي ملء الشاشة", "ستاربوي"]] as const) is(`what to play: ${q}`, playAsk(q)?.args.query === want, playAsk(q));
for (const q of ["open youtube", "play starboy", "search on youtube for coffee", "open youtube and play it", "play starboy on spotify fullscreen", "open youtube and search for coffee and make an excel of it", "full screen", "what is full screen"]) is(`not that: ${q}`, playAsk(q) === null, playAsk(q));
is("full screen alone, and out of it", fullAsk("make it full screen") === "on" && fullAsk("fullscreen please") === "on" && fullAsk("exit full screen") === "off" && fullAsk("en plein écran") === "on" && fullAsk("what is full screen") === null && fullAsk("play x full screen") === null && !splitFull("play a song").full, [fullAsk("make it full screen"), fullAsk("fullscreen please"), fullAsk("exit full screen"), fullAsk("en plein écran"), fullAsk("what is full screen")]);
setFinder(async () => [{ id: "abcdefghijk", title: "The Weeknd - Starboy ft. Daft Punk (Official Video)" }]);
clear(); next = []; tubeIs = "The Weeknd - Starboy ft. Daft Punk (Official Video)";
r = await say("open youtube and play the weeknd starboy and put it fullscreen");
is("the song plays in full screen, opened once", opened.length === 1 && /watch\?v=abcdefghijk/.test(opened[0]) && plays.includes("full f false") && /in full screen/.test(r.sent), [opened, plays, r.sent.slice(-600)]);
clear(); opened = ["there"];
r = await say("make it full screen");
is("full screen for what is on the screen", plays.join() === "full f false" && !asked.length, [plays, asked.length]);
clear(); tubeIs = "";
next = [["browser_open", { url: "youtube.com" }]];
answers = ["Due to security restrictions, I cannot automatically click Play. Please complete the request manually.", "It plays."];
r = await say("take me to youtube then find a calm video for studying and start it");
is("it has its hands after a page was opened, and is told that it can", r.tools.includes("control_windows") && /You CAN do it/.test(r.sent), [r.tools, r.sent.slice(-900)]);
is("the work given back to the user is sent back to it", /you gave the work back to the user/.test(r.sent), r.sent.slice(-900));
answers = []; next = [];
// ---- Looked at on the screen before it is said to be done
clear(); looksAt = [];
const click = ["control_windows", { window: "Contrat", steps: [{ do: "keys", keys: ["a"] }] }] as [string, object];
next = [click];
checks = [{ asked: [{ part: "answer question 1", seen: "ticked", done: true }, { part: "answer question 2", seen: "nothing is ticked", done: false }], next: "click the second answer" }];
answers = ["I have answered all the questions."];
const again = say("answer question 1 and answer question 2");
r = await again;
is("not finished: the model goes back to work with the window as it is now", looksAt.length >= 1 && /Shop lease/.test(looksAt[0]) && /NOT finished/.test(r.sent) && /click the second answer/.test(r.sent) && /\[e\d+\]/.test(r.sent.split("NOT finished")[1] ?? ""), [looksAt.length, r.sent.slice(-900)]);
is("  it did nothing more: said as not finished, never as done", /Not finished/.test(r.text) && /answer question 2/.test(r.text) && !/I have answered all/.test(r.text), r.text.slice(-900));
clear(); looksAt = []; next = [click]; checks = []; answers = ["All is answered."];
r = await say("answer question 1 and answer question 2");
is("finished: looked at once, then said", looksAt.length === 1 && /All is answered/.test(r.text) && !/Not finished/.test(r.text), [looksAt.length, r.text.slice(-500)]);
clear(); looksAt = []; next = []; answers = [];
r = await say("what is this about");
is("a question needs no check", !looksAt.length, looksAt.length);
answers = ["I cannot send the message for you: I do not have permission to automatically send messages due to security and privacy protocols."]; checks = [];
r = await say("send hello to Sara here");
is("'I may not send': it is told that it may, and how", /You have the permission/.test(r.sent) && /gave the work back/.test(r.sent), r.sent.slice(-700));
answers = []; next = []; checks = [];
answers = ["I cannot open comment sections as that requires interacting with specific applications or web pages which I do not have direct access to in this context."];
r = await say("open comment section and write open heart");
is("the comments of the page: the window is read, and 'I have no access' is sent back to it", looked > 0 && /Shop lease/.test(r.sent) && /gave the work back/.test(r.sent) && r.tools.includes("control_windows") && !/direct access/.test(r.text), [looked, r.tools, r.sent.slice(-900), r.text.slice(-300)]);
answers = ["I see the contract. Would you like me to scroll down for you or explain it?", "I scrolled down. Would you like me to read it too?"]; next = []; checks = [];
r = await say("scroll down a little in it");
is("told to do it: an offer is sent back, and none is shown", /you offer or suggest in place of doing/.test(r.sent) && /I scrolled down/.test(r.text) && !/Would you like/.test(r.text) && !/"type":"follow"/.test(r.text), [r.sent.slice(-700), r.text.slice(-500)]);
answers = ["It is a lease. Would you like me to sum it up?"];
r = await say("what is this about");
is("  after a question an offer may stay", /Would you like me to sum it up/.test(r.text), r.text.slice(-400));
answers = [];
r = await say("write a comment nice video");
is("a comment is no video to make", looked > 0 && !r.tools.includes("create_video"), [looked, r.tools]);
answers = []; next = []; checks = [];
// ---- "Do the same for …": the tools of the time before, and no made-up "NOT made"
clear(); checks = [];
{
  const session = `s${Math.random()}`, first = "find EA11111 in people.docx";
  next = [["search_files", { query: "EA11111" }]]; answers = ["It is on page 1."];
  r = await say(first, true, { session, before: [] });
  const before = [{ role: "user", content: first }, { role: "assistant", content: "It is on page 1." }];
  next = []; answers = ["I will read the `gg.docx` file again to search for the code **EA22222**."];
  r = await say("ok do same for EA22222", true, { session, before });
  is("same again: the tool of before is still there, and what was asked before is told", r.tools.includes("search_files") && /They want the work of their request before/.test(r.sent), r.sent.slice(-1500));
  is("  it only said what it will do: told to do it", /called no tool, so nothing was done/.test(r.sent), r.sent.slice(-600));
  is("  no word of a file that was not made", !/NOT made/.test(r.text) && !/I will read/.test(r.text), r.text.slice(-600));
}
answers = []; next = [];
{
  const { onlySays, withoutPlans, sameAgain } = await import("../server/sameAgain.ts");
  is("what is only said, and what is not", onlySays("I will read the file again.") && onlySays("Je vais lire le fichier.") && !onlySays("It is on page 1. If you want, I will look further.") && !onlySays("The total is 5.") && !onlySays("I will not open it."), "");
  is("a file said to be made is still looked for", /x\.docx/.test(withoutPlans("I created x.docx for you.")) && !withoutPlans("I will read gg.docx again.").trim(), withoutPlans("I created x.docx for you."));
  is("same again, in the words people use", ["ok do same for A1", "et pour A1", "what about A1", "نفس الشيء ل A1"].every(sameAgain) && !sameAgain("make a report"), "");
}
clear(); next = []; checks = []; answers = ["It is sent."];
r = await say('open whatsapp and click on Sara Example and write on message telling her "hi, I am testing" and send it');
is("open, click, write and send: the model has the hands for it", r.tools.includes("control_windows") && !/did not find where/.test(r.text), [r.tools, r.text.slice(-500)]);
// ---- "Try again": from where the window is, not from the start
clear(); checks = [];
{
  const session = `s${Math.random()}`, first = "open whatsapp and send hello to Sara", before = [{ role: "user", content: first }, { role: "assistant", content: "I have sent it." }];
  next = [["control_windows", { window: "Contrat", steps: [{ do: "keys", keys: ["a"] }] }]]; answers = ["I have sent it."];
  await say(first, true, { session, before: [] });
  for (const again of ["try again", "you didnt dop anything", first]) {
    clear(); next = []; answers = ["It is there."];
    r = await say(again, true, { session, before });
    is(`"${again}": the window is looked at first, nothing is opened again`, /see in it, and in the steps above, how far the work is/.test(r.sent) && /Shop lease/.test(r.sent) && !opened.length && /hello to Sara/.test(r.sent), [opened, r.sent.slice(-900)]);
  }
  next = []; answers = ["ok"];
  r = await say("try again from the start", true, { session, before });
  is("  from the start, when they say so", !/how far the work is/.test(r.sent), "");
}
answers = []; next = [];
// ---- A step that does nothing is not done for ever, and old windows are forgotten
{
  const { inVain, forgetOld } = await import("../server/didIt.ts");
  const click = { window: "x", steps: [{ do: "click", ref: "e1" }] }, no = { ok: true, text: "Done: click. Nothing new is seen in it: check" }, yes = { ok: true, text: "New or changed: [e2] Text" };
  const log = [{ name: "control_windows", args: click, ...no }, { name: "control_windows", args: click, ...no }];
  is("the same click for nothing is counted", inVain(log, click, no) === 3 && inVain(log, click, yes) === 1 && inVain(log, { ...click, steps: [{ do: "click", ref: "e2" }] }, no) === 1 && inVain([{ name: "control_windows", args: click, ...yes }], click, { ok: true, text: "New or changed: [e3] Text" }) === 1, inVain(log, click, no));
  // The model reads again what comes after a change: so nothing changes at most steps.
  const old: any[] = [], changed: number[] = [];
  for (let i = 0; i < 20; i++) {
    old.push({ role: "tool", tool_name: "control_windows", content: `Window ${i} ${"x".repeat(4500)}` });
    const was = JSON.stringify(old); forgetOld(old);
    if (JSON.stringify(old) !== was) changed.push(i);
  }
  is("old windows are shortened several at once, not at each step", changed.join() === "8,15" && old.filter((m) => m.content.length > 2000).length === 6 && old.at(-1).content.length > 4000 && old.reduce((n, m) => n + m.content.length, 0) < 45_000, [changed, old.map((m) => m.content.length)]);
  clear(); checks = []; answers = ["It did not work."];
  next = Array.from({ length: 3 }, () => ["control_windows", { window: "Contrat", steps: [{ do: "click", ref: "e999" }] }] as [string, object]);
  r = await say("click the button here");
  is("  the model is told", /Do not do it once more/.test(r.sent), r.sent.slice(-900));
}
answers = []; next = [];
// ---- A practice quiz is no exam
clear(); next = []; checks = [];
answers = ["I cannot take an English test for you as that would be dishonest."];
r = await say("ok open a english test and answear it");
is("a practice quiz: told that it is one, and how, and again when it refuses", (r.sent.match(/free practice quiz of the web/g) ?? []).length >= 2 && /practice%20english%20quiz/.test(r.sent) && !/dishonest/.test(r.text), [r.sent.slice(-1500), r.text.slice(-500)]);
r = await say("open my school exam and answer it");
is("  an exam gets no such word", !/free practice quiz/.test(r.sent), "");
answers = [];
// ---- Out of the way while it works in the program behind
const { control_windows, strokesOf } = await import("../server/windows.ts"), seen: boolean[] = [];
(globalThis as any).nabihDesk = { aside: (on: boolean) => seen.push(on), awake() {} };
const { askIn } = await import("../server/folder.ts"), agree = (f: () => Promise<unknown>) => askIn.run((async () => ({ ok: true })) as any, f);
await agree(() => control_windows({ window: "Contrat", steps: [{ do: "read" }] }));
is("reading leaves the small window where it is", !seen.length, seen);
await agree(() => control_windows({ window: "Contrat", steps: [{ do: "scroll" }] }));
await agree(() => control_windows({ window: "Contrat", steps: [{ do: "picture" }] }));
is("it steps aside to scroll and to look, and stays away between two steps", seen.length > 0 && seen.every(Boolean), seen);
await new Promise((ok) => setTimeout(ok, 900));
is("  then it is back", seen.at(-1) === false && seen.filter((x) => !x).length === 1, seen);
// ---- Carried with the mouse, and held over something
{
  const el = (id: string, role: string, name: string) => ({ id, role, name, value: "", depth: 1, off: false, enabled: true, password: false }), did: any[] = [], asks: string[] = [];
  setPc(async (a) => a.steps.map((s) => (did.push(s), s.do === "windows" ? { do: "windows", ok: true, windows: [{ id: "77", title: "Desk", program: "deskapp", front: true }], own: [] } : { do: String(s.do), ok: true, title: "Desk", elements: [el("1", "Text", "Card"), el("2", "Text", "Done list"), el("3", "Slider", "Loudness"), el("4", "ListItem", "Recycle Bin")] })) as any);
  const yes = (f: () => Promise<any>) => askIn.run((async (q: any) => (asks.push(JSON.stringify(q)), { ok: true })) as any, f), use = async (...steps: object[]) => (did.length = 0, (await yes(() => control_windows({ window: "Desk", steps }))).text as string);
  const first = await use({ do: "drag", ref: "e1", to: "e2" });
  is("a drag planned before the window was read is not done", /NOT DONE YET/.test(first) && !did.some((s) => s.do === "drag"), first);
  await use({ do: "drag", ref: "e1", to: "[e2]", y: 150 }, { do: "hover", ref: "e2" });
  const sent = did.filter((s) => /drag|hover/.test(s.do)), before = asks.length;
  is("drag and hover are done, with their places", JSON.stringify(sent) === JSON.stringify([{ do: "drag", id: "1", onto: "2", y: 150 }, { do: "hover", id: "2" }]), sent);
  await use({ do: "drag", ref: "e3", x: 180 });
  is("a slider stays between its ends", did.find((s) => s.do === "drag")?.x === 100 && did.find((s) => s.do === "drag")?.onto === "3", did);
  is("a drag to nowhere is refused", /needs to/.test(await use({ do: "drag", ref: "e1" })));
  is("a drop is an ordinary step", !asks.some((q) => /"danger":true/.test(q)), asks.slice(before));
  await use({ do: "drag", ref: "e1", to: "e4" });
  is("  but the recycle bin is asked about every time", asks.some((q) => /"danger":true/.test(q) && /Recycle Bin/.test(q)), asks);
  const { needsHands } = await import("../server/screen.ts");
  did.length = 0;
  await use({ do: "drag", ref: "e1, e3", to: "e2", slow: true });
  const two = did.find((s) => s.do === "drag") as any;
  is("several things in one drag, slowly when asked", two?.id === "1" && JSON.stringify(two.with) === '["3"]' && two.onto === "2" && two.slow === true, did);
  await use({ do: "draw", ref: "e2", strokes: [[[10, 10], [90, 90]], { shape: "circle", x: 50, y: 50, r: 20 }, { shape: "rect", x: 5, y: 5, w: 20, h: 10 }] });
  const art = did.find((s) => s.do === "draw") as any;
  is("lines and shapes are drawn", art?.id === "2" && art.strokes.length === 3 && art.strokes[0].at.length === 2 && art.strokes[1].cx === 50 && art.strokes[2].at.length === 5, art);
  is("a drawing without places is refused", /^ERROR/.test(await use({ do: "draw", ref: "e2", strokes: [] })) && typeof strokesOf([[["a", 1], [2, 3]]]) === "string" && typeof strokesOf(Array.from({ length: 200 }, () => [[1, 1], [2, 2]])) === "string");
  is("asked in words", needsHands("drag the card to Done") && needsHands("glisse la carte dans Fini") && needsHands("hover over the menu"));
}
// ---- A picture is only looked at, and kept when the user wants one
{
  const { wantsPicture } = await import("../server/windows.ts"), shots: string[] = [], work = process.env.NABIH_WORK_DIR!;
  setPc(async (a) => a.steps.map((s) => (s.do === "picture" && (shots.push(String(s.file)), fs.writeFileSync(String(s.file), "png")), s.do === "windows" ? { do: "windows", ok: true, windows: [{ id: "78", title: "Desk", program: "deskapp", front: true }], own: [] } : { do: String(s.do), ok: true, title: "Desk", elements: [] })) as any);
  const shoot = async (keep: boolean) => (await agree(() => control_windows({ window: "Desk", steps: [{ do: "picture", keep }] }))) as any;
  const look = await shoot(false);
  is("a picture to look at is seen and removed", look.images?.length === 1 && !look.links.length && !fs.existsSync(shots[0]) && !fs.existsSync(path.dirname(shots[0])) && !shots[0].startsWith(work), [look, shots]);
  const kept = await shoot(true);
  is("a picture that is wanted stays", kept.links.length === 1 && fs.existsSync(shots[1]), [kept.text, shots]);
  fs.rmSync(shots[1], { force: true });
  is("who wants one", ["take a screenshot of chrome", "screenshot this", "take a picture of this window", "fais une capture d'écran", "صور الشاشة"].every(wantsPicture) && !["what do you see on my screen", "look at the screen and answer", "open the pictures folder", "click on the photo", "see what excel I have open", "continue"].some(wantsPicture), "");
  const n = shots.length;
  next = [["control_windows", { window: "Desk", steps: [{ do: "picture", keep: true }] }]];
  await say("what is written in this window?");
  is("a small model that keeps one by itself: removed too", shots.length > n && shots.slice(n).every((f) => !fs.existsSync(f)), shots);
  next = [["control_windows", { window: "Desk", steps: [{ do: "picture" }] }]];
  await say("take a screenshot of this window");
  is("  asked for: kept", fs.existsSync(shots.at(-1)!), shots);
  fs.rmSync(shots.at(-1)!, { force: true });
}
// ---- The helper that stays: one for all requests, stopped at once, started again, and never a request twice
{
  const { Hand } = await import("../server/windows.ts"), work = process.env.NABIH_WORK_DIR!, js = path.join(work, "helper.cjs");
  fs.writeFileSync(js, `const m=process.env.NABIH_STAY,say=t=>process.stdout.write("noise\\n"+m+" "+t+"\\n");say("ready");require("readline").createInterface({input:process.stdin}).on("line",l=>{const a=Buffer.from(l,"base64").toString();require("fs").appendFileSync("asked.txt",a+"\\n");if(a==="die")process.exit(1);if(a!=="hang")say(JSON.stringify([process.pid,a]))}).on("close",()=>process.exit())`);
  const h = new Hand(process.execPath, [js], 60_000), ask = async (t: string, s?: AbortSignal) => h.ask(t, s).then((x) => JSON.parse(x!), (e) => String(e.message));
  const a = await ask("one"), b = await ask("سلام");
  is("the same helper answers again", a[0] === b[0] && b[1] === "سلام", [a, b]);
  const stop = new AbortController(), at = Date.now();
  setTimeout(() => stop.abort(), 200);
  is("it is stopped at once", (await ask("hang", stop.signal)) === "stopped by the user" && Date.now() - at < 2000);
  is("one that dies is told, not done again", /did not answer/.test(await ask("die")) && fs.readFileSync(path.join(work, "asked.txt"), "utf8").split("die").length === 2);
  is("and another takes its place", (await ask("two"))[1] === "two");
  h.end();
  is("none can start: the old way is taken", (await new Hand(path.join(work, "none"), []).ask("x")) === null);
}
// ---- A short list, a wait for a text, and a program that is told as open when its window is there
{
  const { setOpener } = await import("../server/windows.ts");
  const el = (id: string, role: string, name: string, depth = 1) => ({ id, role, name, value: "", depth, off: false, enabled: true, password: false }), did: any[] = [];
  let asks = 0;
  const desk = { id: "80", title: "Desk", program: "deskapp", front: true }, calc = { id: "81", title: "Calc", program: "calcapp", front: true };
  setPc(async (a) => a.steps.map((s) => (did.push(s), s.do === "windows" ? { do: "windows", ok: true, own: [], windows: s.ms && ++asks > 1 ? [{ ...desk, front: false }, calc] : [desk] } : { do: String(s.do), ok: true, title: "x", ...(s.do === "wait" ? { count: s.until === "Ready" ? 1 : 0 } : {}), elements: [el("a", "Window", "Desk", 0), el("b", "Pane", "all"), el("c", "Button", "Save", 3), el("d", "Text", "Save", 4), el("e", "Text", "Hello", 3)] })) as any);
  const use = async (o: object) => (await agree(() => control_windows(o as any)) as any).text as string;
  const l = await use({ window: "Desk", steps: [{ do: "read" }] });
  is("only what counts is in the list", /\] Button "Save"/.test(l) && /\] Text "Hello"/.test(l) && !/Pane|\] Window|Text "Save"|\n {2}/.test(l), l);
  const w = await use({ window: "Desk", steps: [{ do: "wait", until: "Ready" }, { do: "wait", gone: "Loading", seconds: 5 }] });
  is("a wait for a text, and how it ended", /"Ready" is there/.test(w) && /"Loading" is still there after 5 s/.test(w) && did.some((s) => s.until === "Ready" && s.ms === 15_000), [w, did]);
  setOpener(async () => "");
  const at = Date.now(), o = await use({ steps: [{ do: "open", what: "calcapp" }] });
  is("open: told in one line, as soon as it is there", o.startsWith('"Calc" is open.') && Date.now() - at < 1500 && did.some((s) => s.before?.[0] === "80"), [o, Date.now() - at]);
}
// ---- Automations: what worked is kept by its name, done again without the model, and never mixed up
{
  const { automationAsk, automations } = await import("../server/automation.ts"), have = [{ name: "morning", ask: "", made: "", calls: [] }];
  const as = (t: string) => automationAsk(t, have), run = (t: string) => { const x = as(t); return x?.do === "run" && x.name === "morning"; };
  is("run: the whole name only", run("run morning") && run("Run automation morning.") && run("lance morning") && run("morning") && !["run morning report", "good morning", "run the morning music", "run evening", "make a morning plan", "save this as morning.docx", "save it"].some((t) => as(t)), "");
  is("save, list, delete", JSON.stringify([as("save this as automation night work"), as("my automations"), as("delete automation morning")]) === JSON.stringify([{ do: "save", name: "night work" }, { do: "list" }, { do: "delete", name: "morning" }]), [as("save this as automation night work"), as("my automations"), as("delete automation morning")]);
  const el = (id: string, role: string, name: string) => ({ id, role, name, value: "", depth: 1, off: false, enabled: true, password: false });
  let did: any[] = [], names = ["New sheet", "Send"], title = "Book - Sheets";
  setPc(async (a) => a.steps.map((s) => (did.push(s), s.do === "under" || s.do === "windows" ? { do: String(s.do), ok: true, own: [], windows: [{ id: "90", title, program: "sheets", front: true }] } : { do: String(s.do), ok: true, title, elements: names.map((n, i) => el(`${n}${i}`, "Button", n)) })) as any);
  const acts = () => did.filter((s) => /click|type|keys/.test(s.do)).map((s) => s.id ?? s.keys[0]);
  const talk = { session: "auto1", before: [] as object[] }, asked1 = "make a new sheet in this window";
  // The window is read by Nabih first: e1 is "New sheet".
  next = [["control_windows", { window: "Book", steps: [{ do: "click", ref: "e1" }, { do: "keys", keys: ["ctrl+b"] }] }]]; answers = ["Done."]; checks = [];
  r = await say(asked1, true, talk);
  is("  the model does it once", acts().join() === "New sheet0,ctrl+b", [acts(), r.text]);
  talk.before = [{ role: "user", content: asked1 }, { role: "assistant", content: r.text }];
  r = await say("save this as automation new page", true, talk);
  is("  kept", /Saved as .{1,3}new page/.test(r.text) && automations().length === 1, r.text);
  did = []; next = []; answers = [];
  r = await say("run new page");
  is("  done again, no model", /"Done: new page/.test(r.text) && acts().join() === "New sheet0,ctrl+b" && !asked.length, [r.text, acts(), asked.length]);
  did = []; title = "Other - Sheets";
  r = await say("run new page");
  is("  another file is open: not touched by it, the model goes on", !acts().length && asked.length > 0 && /saved automation/.test(r.sent) && /no window/.test(r.sent), [acts(), r.sent.slice(-900)]);
  did = []; title = "Book - Sheets"; names = ["New sheet", "New sheet"];
  r = await say("run new page");
  is("  two that look the same: none is clicked", !acts().length && /there 2 times/.test(r.sent), [acts(), r.sent.slice(-900)]);
  r = await say("delete automation new page");
  is("  deleted", /is deleted/.test(r.text) && !automations().length, r.text);
}
// ---- Chess: "I have clicked Play" is not the end, the page has another title then, and the site is not opened a second time. Asked in the large window it is the same work, there over Nabih itself.
for (const quick of [true, false]) {
  const where = quick ? "" : ", from the large window";
  const { Chess } = await import("chess.js"), { forgetGames } = await import("../server/chess.ts");
  const g = new Chess(), replies = ["e5", "Nc6", "Nf6"], S = 60;
  let title = "Play against the computer - Browser", begun = false, from = "", pressed: string[] = [];
  const board = () => {
    const c = createCanvas(600, 520), x = c.getContext("2d");
    x.fillStyle = "#302e2b"; x.fillRect(0, 0, 600, 520);
    g.board().forEach((row, r) => row.forEach((p, k) => {
      x.fillStyle = (r + k) % 2 ? "#739552" : "#ebecd0"; x.fillRect(20 + k * S, 20 + r * S, S, S);
      if (!p) return;
      x.beginPath(); x.arc(20 + (k + 0.5) * S, 20 + (r + 0.5) * S, 19, 0, 7); x.fillStyle = p.color === "w" ? "#fff" : "#222"; x.fill(); x.lineWidth = 2; x.strokeStyle = "#222"; x.stroke();
    }));
    return c.toBuffer("image/png");
  };
  const square = (p: { x: number; y: number }) => "abcdefgh"[Math.floor((p.x - 20) / S)] + (8 - Math.floor((p.y - 20) / S));
  setPc(async (a) => a.steps.map((s: any) => {
    if (s.do === "windows" || s.do === "under") return { do: s.do, ok: true, own: [], windows: [...(quick || s.do === "windows" ? [] : [{ id: "1", title: "Nabih", program: "nabih", front: true }, { id: "2", title: "Budget - Excel", program: "excel", front: false }]), { id: "95", title, program: "browser", front: true }] };
    if (s.do === "click") pressed.push(s.id), (begun = true), (title = "White to move - Browser");
    if (s.do === "grab") fs.writeFileSync(s.file, board());
    if (s.do === "spots" && begun) for (const p of s.at) { const q = square(p); if (from) { try { g.move({ from, to: q }); const y = replies.shift(); if (y && !g.isGameOver()) g.move(y); } catch { /* not a move */ } from = ""; } else from = q; }
    return { do: String(s.do), ok: true, title, x: 0, y: 0, elements: ["Play", "Hint", "New game", "Close"].map((name) => ({ id: name, role: "Button", name, value: "", depth: 1, off: false, enabled: true, password: false })) };
  }));
  forgetGames();
  const w = "Play against the computer";
  next = [["control_windows", { window: w, steps: [{ do: "click", ref: "e1" }] }], null as any, ["chess", { window: w }], ["chess", { window: w, move: "e4" }], null as any, ["control_windows", { window: "White", steps: [{ do: "click", ref: "e2" }] }], ["control_windows", { window: "White", steps: [{ do: "click", ref: "e3" }] }], ["control_windows", { window: "White", steps: [{ do: "click", ref: "e4" }] }], ["browser_open", { url: "https://www.chess.com/play/computer" }], ["chess", { window: w, move: "Bc4" }], ["chess", { window: w, move: "Qh5" }], ["chess", { window: w, move: "Qxf7" }]];
  answers = ["I have clicked Play. Enjoy your game!", "I played e4.", "Checkmate, we won."];
  r = await say("play chess", quick);
  is(`chess: gone on with after Play, with another title, until checkmate${where}`, g.isCheckmate() && g.history().length === 7 && !next.length, [g.history(), next, r.sent.slice(-1500)]);
  is("  the site is not opened again", /not opened again/.test(r.sent), r.sent.slice(r.sent.indexOf("chess.com/play") - 200).slice(0, 1200));
  is("  in a game no hint and no new game is clicked, only what closes a pop-up", pressed.join() === "Play,Close", [pressed, r.sent.split("tool_name").filter((x) => /^[^{]{0,20}control_windows/.test(x)).map((x) => x.slice(0, 420))]);
  is("  only the end is told", /Checkmate, we won/.test(r.text) && !/Enjoy your game/.test(r.text), r.text.slice(-900));
}
{ // Word is open and lets itself be used: the work is done in it, not with clicks
  const { setWordHand } = await import("../server/wordLive.ts"), did: any[] = [];
  setPc(async (a) => a.steps.map((s) => s.do === "under" || s.do === "windows" ? { do: String(s.do), ok: true, windows: [win], own: [] } : { do: String(s.do), ok: true, title: win.title, elements: [] }) as any);
  setWordHand(async (a) => { did.push(...a.steps); return a.steps.map((x: any) => x.do === "look" ? { do: "look", ok: true, doc: "Contrat.docx", cursor: 1, shown: { count: 1, more: false, lines: [{ n: 1, text: "Shop lease, 12 months" }] }, docs: [] } : { do: x.do, ok: true, name: x.file }); });
  r = await say("make it 24 months");
  is("over Word: its text is in what the AI gets, nothing is clicked", did[0]?.do === "look" && asked.some((q) => /Shop lease, 12 months/.test(JSON.stringify(q.messages)) && q.format), [did, r.text.slice(-600)]);
  did.length = 0; await say("play starboy on youtube"); is("  a song is not for Word", !did.length, did);
  did.length = 0; await say("make it 24 months", false); is("  nor what is said in the main window", !did.length, did);
}
{ // "Do" and the name of a song, as it is said in darija
  const { playsSong } = await import("../server/toolHints.ts");
  is("دير and a song: played; not what is done on the screen or in a file", ["دير weekend starboy", "دير ليا the weeknd - blinding lights"].every(playsSong) && !["دير full screen", "دير table word", "دير ليا جدول", "دير starboy", "دير google search", "دير dark mode"].some(playsSong));
}
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
