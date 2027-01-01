/** npx tsx scripts/test-modes.ts: Goal goes on until the list is met, Run overnight asks nobody and stops in time, Voice is short, and a broken call is put right. */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih modes "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1800)}`); if (!ok) bad++; };
/** What the model says next, and what the check says next. */
let next: any[] = [], checks: any[] = [], forms: any[] = [], got: any[] = [], slow = 0;
const ollama = http.createServer(async (q, r) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools", "thinking"], details: {} }));
  if (q.url !== "/api/chat") return void r.end("{}");
  const j = JSON.parse(b);
  got.push(j);
  if (slow) await new Promise((ok) => setTimeout(ok, slow));
  const review = j.format?.properties?.verdict;
  const m = review ? { content: JSON.stringify(checks.shift() ?? { verdict: "pass", asked: [], checks: [], fixes: [] }) } : j.format ? { content: JSON.stringify(forms.shift() ?? {}) } : next.shift() ?? { content: "Done." };
  if (m.fail) return void ((r.statusCode = 500), r.end(JSON.stringify({ error: m.fail })));
  r.end(JSON.stringify({ message: m }) + "\n" + JSON.stringify({ message: {}, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => ollama.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(ollama.address() as any).port}`;
const { startServer } = await import("../server/app.ts");
const { Watch, ending, itemsOf, hoursOf } = await import("../server/modes.ts");
const { brokenCall, wrongShape } = await import("../server/callFix.ts");
const { Ear } = await import("../src/lib/ear.ts");
const awake: boolean[] = [];
(globalThis as any).nabihDesk = { awake: (on: boolean) => awake.push(on), news: () => false, here: () => true };
const port = await startServer({ port: 0, production: true });
const call = (name: string, args: unknown) => ({ content: "", tool_calls: [{ function: { name, arguments: args } }] });
const chat = async (content: string, settings: object, onEvent?: (e: any) => void) => {
  got = [];
  const res = await fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { model: "fake:1b", ...settings }, session: `m${Math.random()}`, messages: [{ role: "user", content }] }) });
  const events = (await res.text()).split("\n\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5)));
  events.forEach((e) => onEvent?.(e));
  return { events, text: events.filter((e) => e.type === "text_delta").map((e) => e.text).join("") };
};
const note = (name: string) => /xlsx$/.test(name) ? call("create_spreadsheet", { filename: name, columns: ["Town", "Tax"], rows: [["Alpha", 120], ["Beta", 80]] }) : call("write_report", { filename: name, title: "Olives", content: `# ${name}\n\n${"The trees are watered in the evening, and the fruit is picked by hand in the autumn. ".repeat(12)}` });
const asked = (...l: Array<[string, boolean]>) => ({ asked: l.map(([part, done]) => ({ part, done, note: done ? "seen" : "not there" })), verdict: l.every((x) => x[1]) ? "pass" : "fix", checks: [], fixes: [] });
try {
  is("the list is read line by line, whatever its marks", JSON.stringify(itemsOf("1. make a.xlsx\n- make b.xlsx\n[ ] make c.xlsx; make d.xlsx\n\n")) === JSON.stringify(["make a.xlsx", "make b.xlsx", "make c.xlsx", "make d.xlsx"]), itemsOf("1. make a.xlsx\n- make b.xlsx\n[ ] make c.xlsx; make d.xlsx\n\n"));

  // Goal: four rounds, more than an ordinary request gets.
  const names = ["a.xlsx", "b.xlsx", "c.xlsx", "d.xlsx"], list = names.map((n) => `make the Excel ${n} with the taxes of Alpha and Beta`);
  next = names.flatMap((n) => [note(n), { content: `I wrote ${n}.` }]);
  checks = names.map((_, i) => asked(...list.map((l, k): [string, boolean] => [l, k <= i])));
  let r = await chat(list.join("\n"), { mode: "goal" });
  is("goal: goes on until each file is there", names.every((n) => fs.existsSync(path.join(box, "resultats", n)) || fs.readdirSync(path.join(box, "resultats")).includes(n)), fs.readdirSync(box));
  is("goal: the list with its ticks is at the end, once", (r.text.match(/✅/g) ?? []).length === 4 && !/❌/.test(r.text) && /All of it is met/.test(r.text), r.text);
  is("goal: only the last answer is shown", !/I wrote a\.xlsx/.test(r.text) && /I wrote d\.xlsx/.test(r.text), r.text);
  is("goal: the computer stays awake for it, until it ends", awake.filter(Boolean).length === awake.length / 2 && awake.length === 4, awake);

  // The same thing missing three times: it stops, and says so.
  next = [note("e.xlsx"), ...Array.from({ length: 9 }, () => ({ content: "All is done." }))];
  checks = Array.from({ length: 9 }, () => asked(["write e.xlsx", true], ["send it to the moon", false]));
  r = await chat("make the Excel e.xlsx with the taxes of Alpha and Beta\nsend it to the moon", { mode: "goal" });
  is("goal: what cannot be done ends it, and is said", /1 of 2 met/.test(r.text) && /❌ send it to the moon/.test(r.text) && got.filter((g) => g.format?.properties?.verdict).length === 3, [r.text, got.length]);

  // Chat: as before, two checks at most and no list.
  next = [note("f.xlsx"), ...Array.from({ length: 9 }, () => ({ content: "All is done." }))];
  checks = Array.from({ length: 9 }, () => asked(["write f.xlsx", true], ["x y", false]));
  r = await chat("make the Excel f.xlsx with the taxes of Alpha and Beta and then send it to the moon", {});
  is("chat: nothing changes", !/[✅❌]/.test(r.text) && !JSON.stringify(got).includes("(GOAL:") && got.filter((g) => g.format?.properties?.verdict).length <= 2, r.text);

  // Night: nobody is asked.
  fs.writeFileSync(path.join(box, "old.txt"), "keep me");
  const w = new Watch(1, 0, () => 0);
  is("night: what goes on by itself goes on, a deletion waits for the user", w.answer({ title: "MOVE 2 files", detail: "", danger: false }, true).ok && !w.answer({ title: "DELETE old.txt", detail: "", danger: true }, false).ok && w.needs.join() === "DELETE old.txt");
  is("night: it is told in the morning", /Needs you[\s\S]*- DELETE old\.txt/.test(ending({ mode: "night", items: ["x"], review: { verdict: "pass", checks: [], fixes: [] }, stuck: false, watch: w, lang: "en" })));
  is("night: the hours have their limits", hoursOf(99) === 24 && hoursOf(undefined) === 8 && hoursOf(-3) === 0.25);
  let used = 0;
  const t = new Watch(1, 100, () => used);
  const before = t.look();
  used = 101;
  is("night: the budget stops the tools", !before && t.look() && t.over === "tokens" && t.signal.aborted);
  next = [note("g.xlsx"), { content: "The file is made." }];
  checks = [asked(["write g.xlsx", true])];
  r = await chat("make the Excel g.xlsx with the taxes of Alpha and Beta", { mode: "night", hours: 1 });
  is("night: it works alone, and nothing is asked", /The file is made/.test(r.text) && JSON.stringify(got[0]).includes("(LONG TASK:") && !r.events.some((e) => e.type === "confirm" || e.type === "error"), r.text);
  // Its time is over in the middle.
  const real = Date.now;
  let ahead = 0;
  Date.now = () => real() + ahead;
  next = [note("h.xlsx"), ...Array.from({ length: 30 }, (_, i) => note(`h${i}.xlsx`))];
  checks = [];
  slow = 150;
  setTimeout(() => (ahead = 2 * 3600_000), 900);
  const from = real();
  const all = next.length;
  r = await chat("make many Excel files with the taxes of Alpha and Beta", { mode: "night", hours: 1 });
  Date.now = real;
  slow = 0;
  is("night: it stops at its limit and says it", /the time limit was reached/.test(r.text) && next.length > 5 && next.length < all && real() - from < 40_000, [r.text, next.length]);

  // Voice.
  next = [{ content: "It is ten o'clock." }];
  r = await chat("what is a good hour to water olive trees", { mode: "voice" });
  is("voice: short words, no plan and no check", /SPOKEN conversation/.test(JSON.stringify(got[0])) && !got.some((g) => g.format) && got[0].think === false && /ten o'clock/.test(r.text), [got.length, got[0]?.think, r.text]);
  const say = await fetch(`http://127.0.0.1:${port}/api/say`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "  " }) });
  is("voice: nothing to say is no error", say.ok && (await say.text()) === "");
  is("voice: Darija is answered in standard Arabic", /Darija[^.]*standard Arabic/.test(JSON.stringify(got[0])));
  for (const spoken of [true, false]) {
    next = [{ content: "It is ten o'clock." }];
    got.length = 0;
    await (await fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quick: true, spoken, session: `small_${spoken}`, messages: [{ role: "user", content: "what is a good hour to water olive trees" }] }) })).text();
    is(`voice: in the small window, ${spoken ? "short words to be heard" : "typed words as before"}`, got.length > 0 && got.some((g) => /SPOKEN conversation/.test(JSON.stringify(g))) === spoken, got.length);
  }
  const hear = await (await fetch(`http://127.0.0.1:${port}/api/hear`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).text();
  is("voice: no sound is said, not a crash", /"error":"there is no sound"/.test(hear), hear);
  const { readable, sentences } = await import("../server/quickVoice.ts");
  is("voice: the first sentence is said alone, long ones are cut", sentences("نعم. فتحت الملف. ماذا تريد؟").length === 2 && sentences("kalima ".repeat(200)).every((x) => x.length <= 240) && sentences("… !").length === 0, sentences("نعم. فتحت الملف. ماذا تريد؟"));
  is("voice: signs are made plain", readable("Oui — « ok » 😀") === 'Oui - " ok "', readable("Oui — « ok » 😀"));
  if (process.env.NABIH_QUICK_VOICE_DIR) {
    for (const text of ["المجموع هو 42 درهما. ماذا تريد الآن؟", "Le total est de 42. C'est dans le fichier.", "The total is 42."]) {
      const lines = (await (await fetch(`http://127.0.0.1:${port}/api/say`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) })).text()).trim().split("\n").map((l) => JSON.parse(l));
      const size = lines.reduce((n, l) => n + (l.wav ? Buffer.from(l.wav, "base64").length : 0), 0) / 88200;
      is(`voice: "${text.slice(0, 20)}" is heard`, size > 1 && size < 12 && !lines.some((l) => l.error), [size, lines.map((l) => Object.keys(l)[0] + (l.error ?? ""))]);
    }
  }

  // Where a sentence ends.
  const run = (levels: Array<[number, number]>, noise = 0.004) => { let at = 0; const e = new Ear(0); for (const [level, ms] of levels) for (const end = at + ms; at < end; at += 80) { const h = e.hear(level || noise, at); if (h === "done" || h === "empty") return [h, at]; } return ["", at]; };
  const one = run([[0, 2000], [0.3, 900], [0, 700], [0.25, 1200], [0, 3000]]);
  is("ear: a short pause does not cut the sentence, a long one ends it", one[0] === "done" && Number(one[1]) > 6000 && Number(one[1]) < 6400, one);
  is("ear: a click is not a word", run([[0, 1000], [0.5, 80], [0, 3000]])[0] === "", run([[0, 1000], [0.5, 80], [0, 3000]]));
  for (const [what, noise, voice] of [["a fan", 0.05, 0.4], ["a loud room", 0.1, 0.5], ["a weak microphone", 0.0008, 0.02]] as const) {
    const r = run([[0, 2000], [voice, 500], [0, 200], [voice, 500], [0, 200], [voice, 500], [0, 4000]], noise);
    is(`ear: hears the sentence and its end with ${what}`, r[0] === "done" && Number(r[1]) > 5000 && Number(r[1]) < 5800, r);
  }
  is("ear: a fan alone is not a voice", run([[0, 25_000]], 0.05)[0] === "empty", run([[0, 25_000]], 0.05));
  is("ear: a noisy room is not a voice, and is started again", run([[0, 25_000]], 0.018)[0] === "empty", run([[0, 25_000]], 0.018));

  // Calls that no tool can take.
  const p = { type: "object", properties: { path: { type: "string" }, action: { type: "string", enum: ["read", "write"] } }, required: ["path"] };
  is("a wrong shape is seen, a right one left alone", wrongShape(p, '{"path": "a') && wrongShape(p, {}) === "path missing" && /one of/.test(wrongShape(p, { path: "a", action: "eat" })) && !wrongShape(p, { path: "a", action: "Read" }) && !wrongShape(p, '{"path":"a"}'));
  is("the error of Ollama is known", brokenCall(new Error("error parsing tool call: raw='{\"a\": ' , err=unexpected end of JSON input (HTTP 500)")) && !brokenCall(new Error("model requires more system memory")));
  next = [{ content: "", fail: "error parsing tool call: raw='{\"filename\": ' , err=unexpected end of JSON input" }, { content: "It is written." }];
  forms = [{ tool: "write_report" }, note("i.docx").tool_calls[0].function.arguments];
  r = await chat("write a short report on olives in i.docx", { planFirst: false, reviewWork: false });
  is("a call Ollama cannot read is made again with the form", fs.readdirSync(path.join(box, "resultats")).includes("i.docx") && !r.events.some((e) => e.type === "error"), [r.text, r.events.filter((e) => e.type === "error")]);
  next = [call("write_report", '{"filename": "j.docx", "title": "Ol'), { content: "It is written." }];
  forms = [note("j.docx").tool_calls[0].function.arguments];
  r = await chat("write a short report on olives in j.docx", { planFirst: false, reviewWork: false });
  is("a call with broken JSON is filled in again before it runs", fs.readdirSync(path.join(box, "resultats")).includes("j.docx") && !r.events.some((e) => e.type === "tool_result" && e.toolCall.status === "error"), r.text);
} catch (e: any) {
  is("no error", false, e?.stack ?? String(e));
}
console.log(bad ? `${bad} BAD` : "all right");
// On Windows the helper of the small window is still in this folder: it ends with this process.
try { fs.rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temporary folder */ }
process.exit(bad ? 1 : 0);
