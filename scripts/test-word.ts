/** npx tsx scripts/test-word.ts: a request over open Word documents is done in them; every step of data/apps/word.ps1, on a stand-in for Word. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, WORK } from "../server/config.ts";
import { type Question, askIn } from "../server/folder.ts";
import { setPc } from "../server/windows.ts";
import { type WordDid, checkedWord, forWord, onWord, setWordHand, wordInFront } from "../server/wordLive.ts";

fs.mkdirSync(WORK, { recursive: true });
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 2500)}`); if (!ok) bad++; };
for (const t of ["make this shorter", "put the second part of the contract in the letter", "compare the two word files", "صحح الأخطاء", "traduis en français", "change the price everywhere"]) is(`for Word: ${t}`, forWord(t));
for (const t of ["hello", "play a song on youtube", "what is the weather", "copy this to excel"]) is(`not for Word: ${t}`, !forWord(t));
const why = (x: object) => { const c = checkedWord(x); return typeof c === "string" ? c : ""; };
is("what cannot be is said", /needs text/.test(why({ do: "write" })) && /needs from/.test(why({ do: "delete" })) && /unknown/.test(why({ do: "print" })) && /needs find/.test(why({ do: "replace", value: "x" })) && /at is/.test(why({ do: "write", text: "x", at: "there" })) && /needs what/.test(why({ do: "format" })) && /without its folder/.test(why({ do: "open_doc", name: "C:\\x\\a.docx" })));
is("lines, all the documents, a new one", JSON.stringify((checkedWord({ do: "write", text: "a\n\nb\n" }) as any).lines) === '["a","","b"]' && (checkedWord({ do: "replace", find: "a", docs: ["all"] }) as any).everywhere && (checkedWord({ do: "copy_to", to_doc: "a new document" }) as any).to_doc === "new");

// ---- the script itself, with the stand-in in place of the part that finds Word
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih word ")), script = path.join(dir, "word.ps1"), part = /#region attach[\s\S]*?#endregion/;
const real = fs.readFileSync(path.join(DATA_DIR, "apps", "word.ps1"), "utf-8");
is("the script has its part that finds Word", part.test(real));
fs.writeFileSync(script, real.replace(part, () => `Add-Type -TypeDefinition ([IO.File]::ReadAllText('${path.resolve("scripts/fake-word.cs").replace(/'/g, "''")}'))\nfunction Attach($w) { return [WMake]::Start() }\nfunction SideBySide($all) { [Console]::Error.WriteLine('WD side ' + $all.Count) }`));
const shell = process.platform === "win32" ? "powershell.exe" : "pwsh", policy = process.platform === "win32" ? ["-ExecutionPolicy", "Bypass"] : [];
function run(steps: object[], which = script): { did: WordDid[]; log: string } {
  const file = path.join(dir, "steps.json");
  fs.writeFileSync(file, JSON.stringify({ window: "1", steps }));
  const r = spawnSync(shell, ["-NoProfile", "-NonInteractive", ...policy, "-File", which], { env: { ...process.env, NABIH_STEPS_FILE: file }, encoding: "utf-8" });
  try { return { did: JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))).results, log: r.stderr }; } catch { console.log((r.stdout + r.stderr).slice(0, 2500)); return { did: [], log: "" }; }
}
const LOOK = { do: "look", lines: 100, letters: 5000 }, READ = { do: "read", letters: 9000 };
const lines = (d?: WordDid) => d?.shown?.lines.map((l) => `${l.n}${l.cell ? "|" : ""}${l.level ? "#" : ""} ${l.text}`).join("\n");
if (!spawnSync(shell, ["-NoProfile", "-c", "1"]).error) {
  const a = run([LOOK]).did[0];
  is("the document is read: headings, cells, where the cursor is, the others", a?.doc === "letter.docx" && lines(a) === "1# Chapter one\n2 Dear Sara,\n3 The price is 100.\n4| N\n5| 5\n7 Thank you." && a.cursor === 3 && a.selection === "he pri" && a.left === 700 && a.docs?.map((d) => d.name).join() === "contract.docx,closed form.docx" && a.docs[0].shown?.lines[2].text === "Signed in Rabat.", [a, lines(a)]);
  const b = run([{ do: "write", at: "2", lines: ["# New part", "- one", "سطر عربي"] }, { do: "write", at: "2", lines: ["After it."] }, { do: "rewrite", from: 3, sees: "The price", lines: ["The price is 90.", "And more."] }, { do: "format", from: 3, bold: true, align: "center", fill: "#FFF2A8" }, { do: "delete", from: 7 }, { do: "write", at: "start", lines: ["Title"] }, { do: "write", at: "cursor", lines: ["here"] }, READ]);
  is("the numbers stay right for all the steps", b.did.every((d) => d.ok) && lines(b.did[7]) === "1 Title\n2# Chapter one\n3 Dear Sara,\n4 New part\n5 one\n6 سطر عربي\n7 After it.\n8 The price is 90.\n9 here\n10 And more.\n11| N\n12| 5", [lines(b.did[7]), b]);
  is("  a heading, a list, Arabic from the right, one Ctrl+Z for all", ["style -2 [New part", "style -49 [one", "order 0 [سطر", "bold 1 [The price is 90.", "align 1 [The price is 90.", "undo Nabih", "undo end"].every((x) => b.log.includes(x)), b.log);
  const c = run([{ do: "replace", find: "price", value: "cost", everywhere: true }, { do: "format", find: "Rabat", doc: "contract", bold: true }, { do: "copy_to", doc: "contract.docx", from: 2, to: 3, at: "2", to_doc: "letter" }, READ, { do: "copy_to", from: 1, to: 2, to_doc: "new" }, { do: "join" }, { do: "read", doc: "Document5", letters: 9000 }, { do: "replace", find: "nowhere", value: "" }]);
  is("a word changed in every open document, a closed form is left and said", c.did[0]?.count === 3 && /closed form\.docx: protected/.test(c.did[0].name ?? "") && c.log.includes("bold 1 [Rabat]"), [c.did[0], c.log]);
  is("a part of one document goes into another, at its place", /2 Dear Sara,\n3 The cost is 100, one cost\.\n4 Signed in Rabat\.\n(5 \n)?\d+ The cost is 100\./.test(lines(c.did[3]) ?? ""), lines(c.did[3]));
  is("  into a new one, and all of them joined", c.did[4]?.made === "Document4" && c.did[5]?.ok && /^4 documents/.test(c.did[5].name ?? "") && /Chapter one[\s\S]*Chapter A[\s\S]*Form/.test(lines(c.did[6]) ?? "") && c.log.includes("break 7"), [c.did.slice(4), c.log]);
  is("  a word that stands nowhere: said", c.did[7]?.ok === false && /stands nowhere/.test(c.did[7].why ?? ""), c.did[7]);
  const d = run([{ do: "table", at: "end", values: [["a", "b"], ["1"]] }, { do: "comment", from: 2, text: "ok?" }, { do: "compare", to_doc: "contract" }, { do: "open_doc", name: "offer" }, { do: "side_by_side" }, { do: "close_doc", doc: "offer" }, { do: "copy", file: path.join(dir, "نسخة") }, { do: "save" }]);
  is("table, comment, compare, open without macros, beside each other, close, copy", d.did.slice(0, 7).every((x) => x.ok) && d.did.length === 8 && d.log.includes("table 2x2 [a\tb|1") && d.log.includes("comment ok? [Dear Sara,") && [d.did[2].changed].flat().join() === "gone: old,new: new" && d.log.includes("opened, macros 3") && d.log.includes("side 4") && d.log.includes("offer.docx: closed") && fs.existsSync(path.join(dir, "نسخة.xml")), d);
  const pf = path.join(dir, "p.png"); fs.writeFileSync(pf, "x");
  const pd = run([{ do: "picture", at: "2", file: pf }, { do: "write", at: "2", lines: ["Under it."] }, READ]);
  is("a picture has its own line, what comes after stands under it", pd.did.every((x) => x.ok) && /picture p\.png at \d+(?! MISSING)/.test(pd.log) && !/MISSING/.test(pd.log) && /2 Dear Sara,[\s\S]*Under it\.[\s\S]*The price is 100/.test(lines(pd.did[2]) ?? ""), [pd, lines(pd.did[2])]);
  is("  never saved without a place", /no place on the disk/.test(d.did[7]?.why ?? ""), d.did[7]);
  const e = run([{ do: "rewrite", from: 3, sees: "Another text", lines: ["x"] }]), f = run([{ do: "delete", from: 40 }]), g = run([{ do: "write", doc: "closed form", at: "end", lines: ["x"] }]);
  is("the user changed the text meanwhile, no such paragraph, protected: said, nothing done", /changed meanwhile/.test(e.did[0]?.why ?? "") && /paragraphs 1 to 7/.test(f.did[0]?.why ?? "") && /protected/.test(g.did[0]?.why ?? "") && !/delete \[/.test(e.log + f.log), [e, f, g]);
  if (process.platform === "win32") is("a window without a document is told", /Protected View/.test(run([LOOK], path.join(DATA_DIR, "apps", "word.ps1")).did[0]?.why ?? ""));
} else console.log("(no PowerShell here: the script is not tried)");

// ---- the work, with a model that is told what to say
const win = { id: "1", title: "letter.docx - Word", program: "winword", front: true } as any;
const L = (...t: string[]) => ({ lines: t.map((text, i) => ({ n: i + 1, text })), count: t.length, more: false });
const seen: WordDid = { do: "look", ok: true, doc: "letter.docx", cursor: 1, left: 0, tables: 0, shown: L("Dear Sara,", "The price is 100."), docs: [{ name: "contract.docx", left: 800, shown: L("Contract", "The price is 90.") }] };
let steps: any[] = [], asked: Question[] = [], prompts: string[] = [];
setWordHand(async (a) => { steps.push(...a.steps); return a.steps.map((s: any) => (s.do === "look" ? seen : s.do === "copy" ? { do: "copy", ok: true, name: `${s.file}.docx` } : s.do === "compare" ? { do: "compare", ok: true, count: 1, changed: ["gone: 100", "new: 90"], made: "Compare 1" } : { do: s.do, ok: true })); });
const go = (ask: string, answers: any[], yes = true, before = "") => { steps = []; asked = []; prompts = []; let i = 0; return askIn.run(async (q) => (asked.push(q), { ok: yes }), () => onWord({ ask, before, lang: "en", picture: false, online: "", say: () => {}, model: async (p) => (prompts.push(p), answers[Math.min(i++, answers.length - 1)]) }, win)); };
let r = await go("put the price of the right one in the left one", [{ here: true, steps: [{ do: "rewrite", from: 2, text: "The price is 90." }], done: true, say: "The price is 90 now." }]);
is("done in one go, without a question, a copy first; both documents are seen with their side", r?.text === "The price is 90 now." && !asked.length && prompts.length === 1 && steps.map((s) => s.do).join() === "look,copy,rewrite" && steps[2].sees === "The price is 100." && /"letter\.docx", on the LEFT/.test(prompts[0]) && /"contract\.docx", on the RIGHT[\s\S]*2\tThe price is 90\./.test(prompts[0]) && /before Nabih/.test(r.copy ?? ""), [r, steps, prompts[0]?.slice(0, 1200)]);
r = await go("change the price everywhere", [{ here: true, steps: [{ do: "replace", find: "price", value: "cost", everywhere: true }], done: true, say: "Changed." }]);
is("  every document that changes is kept as it was", steps.filter((s) => s.do === "copy").map((s) => s.doc).join() === "letter.docx,contract.docx", steps);
r = await go("remove the price line", [{ here: true, steps: [{ do: "delete", from: 2 }], done: true, say: "Removed." }], false);
is("  what goes away is asked, in simple words; no: nothing", asked.length === 1 && /begins "The price is 100\."/.test(asked[0].detail) && r?.text === "Nothing was changed." && !steps.some((s) => s.do === "delete"), [r, asked]);
r = await go("what is different", [{ here: true, steps: [{ do: "compare", to_doc: "contract.docx" }], done: true, say: "guess" }, { here: true, steps: [], done: true, say: "The price: 100 became 90." }]);
is("  what a comparison gives is seen before it is said", r?.text === "The price: 100 became 90." && /gone: 100/.test(prompts[1]) && !r.copy, [r, prompts[1]?.slice(-900)]);
r = await go("fix the price", [{ here: true, steps: [{ do: "rewrite", from: 2, text: "x" }, { do: "save" }], done: true, say: "Saved." }, { here: true, steps: [{ do: "rewrite", from: 2, text: "x" }], done: true, say: "Done." }]);
is("  saved only when the user says so", r?.text === "Done." && !steps.some((s) => s.do === "save"), [r, steps]);
r = await go("make it shorter", [{ here: true, steps: [], done: true, say: "Please paste the text of the document." }, { here: true, steps: [{ do: "rewrite", from: 2, text: "x" }], done: true, say: "Shorter now." }]);
is("  asking for the text is sent back", r?.text === "Shorter now." && prompts.length === 2, r);
r = await go("make it shorter", [{ here: true, steps: [], done: true, say: "I have shortened the letter." }]);
is("  saying it without doing it is not told as done", /could not/.test(r?.text ?? "") && prompts.length === 3, r);
is("  about something else: goes on as usual", (await go("how old is the moon", [{ here: false, steps: [], done: true, say: "" }])) === null);
setPc(async () => [{ do: "under", ok: true, windows: [{ id: "9", title: "Player", program: "player" }, win] }] as any);
is("Word under something small is found when it is named, else not", (await wordInFront("fix this in word"))?.id === "1" && (await wordInFront("fix this")) === null);
fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
