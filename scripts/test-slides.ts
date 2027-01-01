/** npx tsx scripts/test-slides.ts: a request over open slides is done in them; every step of data/apps/powerpoint.ps1, on a stand-in for PowerPoint. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, WORK } from "../server/config.ts";
import { type Question, askIn } from "../server/folder.ts";
import { type SlidesDid, checkedSlide, deck, forSlides, onSlides, setSlidesHand } from "../server/slidesLive.ts";

fs.mkdirSync(WORK, { recursive: true });
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 2500)}`); if (!ok) bad++; };
for (const t of ["make this title bigger", "add a slide after this one about the prices", "translate all the slides to French", "كبر العنوان", "supprime cette diapo", "start the presentation"]) is(`for the slides: ${t}`, forSlides(t));
for (const t of ["hello", "play a song on youtube", "what is the weather", "put it in excel"]) is(`not for the slides: ${t}`, !forSlides(t));
const c = (x: object) => checkedSlide(x, 3, 2) as any;
is("what cannot be is said", /unknown/.test(c({ do: "print" })) && /slides 1 to 3/.test(c({ do: "go", slide: 9 })) && /needs shape/.test(c({ do: "text", text: "x" })) && /needs what/.test(c({ do: "format" })) && /needs file/.test(c({ do: "picture", file: "../../secret.png" })) && /needs shape/.test(c({ do: "delete" })) && /percent/.test(c({ do: "place", shape: "1", x: 900 })));
is("the slide in front when none is named; lines without their signs; colours by name", c({ do: "text", shape: "[2]", text: "- a\n* b\n1. c" }).slide === 2 && c({ do: "text", shape: "[2]", text: "- a\n* b\n1. c" }).lines.join() === "a,b,c" && c({ do: "format", color: "red" }).color === "#C00000" && c({ do: "add_slide", title: "x", text: "y" }).after === 2);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih slides ")), script = path.join(dir, "powerpoint.ps1"), part = /#region attach[\s\S]*?#endregion/, real = fs.readFileSync(path.join(DATA_DIR, "apps", "powerpoint.ps1"), "utf-8");
is("the script: the part that finds PowerPoint, and only plain letters", part.test(real) && /^[\x00-\x7f]*$/.test(real));
fs.writeFileSync(script, real.replace(part, () => `Add-Type -TypeDefinition ([IO.File]::ReadAllText('${path.resolve("scripts/fake-powerpoint.cs").replace(/'/g, "''")}'))\nfunction Attach($w) { return [PMake]::Start() }`));
const shell = process.platform === "win32" ? "powershell.exe" : "pwsh", policy = process.platform === "win32" ? ["-ExecutionPolicy", "Bypass"] : [];
function run(steps: object[], which = script): { did: SlidesDid[]; log: string } {
  const file = path.join(dir, "steps.json");
  fs.writeFileSync(file, JSON.stringify({ window: "7", steps }));
  const r = spawnSync(shell, ["-NoProfile", "-NonInteractive", ...policy, "-File", which], { env: { ...process.env, NABIH_STEPS_FILE: file }, encoding: "utf-8" });
  try { return { did: JSON.parse(r.stdout.slice(r.stdout.indexOf("{"))).results, log: r.stderr }; } catch { console.log((r.stdout + r.stderr).slice(0, 2500)); return { did: [], log: "" }; }
}
const LOOK = { do: "look" }, titles = (d?: SlidesDid) => d?.slides?.map((s) => s.shapes.find((x) => x.kind === "title")?.text).join(" / ");
if (!spawnSync(shell, ["-NoProfile", "-c", "1"]).error) {
  const a = run([LOOK]).did[0], two = a?.slides?.[1];
  is("the slides are read: titles, points, a table, a group, notes, what is in front and selected", a?.doc === "offer.pptx" && a.current === 2 && titles(a) === "Our offer / The price / Thank you" && two?.shapes[1].text === "The price is 100\nPrice per month" && two.shapes[2].rows?.[1][1] === "100" && two.shapes.find((x) => x.ref === "4.1")?.text === "in a group" && two.notes === "say hello" && [a.selected].flat().join() === "2" && a.selection === "price" && two.shapes[2].at.join() === "10,60,40,20", a);
  const b = run([{ do: "format", slide: 2, shape: "1", grow: 10, bold: true }, { do: "delete", slide: 2, shape: "1" }, { do: "text", slide: 2, shape: "2", lines: ["One", "Two"] }, { do: "cell", slide: 2, shape: "3", row: 2, col: 2, text: "90" }, { do: "delete_slide", slide: 1 }, { do: "text", slide: 3, shape: "1", lines: ["شكرا لكم"] }, { do: "notes", slide: 3, text: "a\nb" }, LOOK]);
  const last = b.did[7];
  is("the numbers stay right for all the steps of one answer", b.did.length === 8 && b.did.every((d) => d.ok) && last.slides?.length === 2 && last.slides[0].shapes[0].text === "One\nTwo" && last.slides[0].shapes[1].rows?.[1][1] === "90" && last.slides[1].shapes[0].text === "شكرا لكم" && last.slides[1].notes === "a\nb", [b.did, b.log]);
  is("  bigger from its own size, Arabic from the right, one Ctrl+Z", ["size 28 [The price]", "bold -1 [The price]", "direction 2", "align 3", "undo"].every((x) => b.log.includes(x)) && b.log.split("PP undo").length === 2, b.log);
  const d = run([{ do: "add_slide", after: 2, layout: "content", title: "A", lines: ["x", "y"] }, { do: "add_slide", after: 2, layout: "two", title: "B", lines: ["1", "2", "3"] }, { do: "add_slide", after: 0, layout: "title_only", title: "First", lines: [] }, { do: "add_slide", after: 0, layout: "blank", title: "Second", lines: ["z"] }, { do: "move_slide", slide: 1, after: 3 }, { do: "duplicate", slide: 3 }, LOOK]);
  const e = d.did[6];
  is("new slides one after the other, moved, doubled", e?.ok && e.slides?.map((s) => s.shapes[0].text).join() === "First,Second,The price,A,B,Thank you,Our offer,Thank you".replace("Thank you,Our offer,Thank you", "Thank you,Thank you,Our offer") && e.slides[4].shapes.slice(1).map((s) => s.text).join("|") === "1\n2|3", [e?.slides?.map((s) => s.shapes.map((x) => x.text)), d.log, d.did.find((x) => !x.ok)]);
  const f = run([{ do: "replace", find: "price", value: "price now" }, { do: "table", slide: 3, values: [["a", "b"], ["1"]], x: 10, w: 50 }, { do: "add_text", slide: 3, lines: ["note"], x: 5, y: 90 }, { do: "picture", slide: 3, file: path.join(dir, "p.png"), w: 20 }, { do: "background", everywhere: true, color: "#1B2A49" }, { do: "format", everywhere: true, color: "#FFFFFF" }, { do: "place", slide: 2, shape: "2", x: 50, y: 50, w: 25, h: 25 }, { do: "go", slide: 3 }, { do: "copy", file: path.join(dir, "نسخة") }, { do: "save" }, LOOK]);
  is("a word everywhere (the new one holds the old one), a table, a text, a picture, colours, a place, the copy", f.did.slice(0, 9).every((x) => x.ok) && f.did[0].count === 3 && f.log.includes("picture p.png") && f.log.split("fill background color 4794907").length === 4 && f.log.includes("[Thank you] color 16777215") && f.log.includes("go 3") && fs.existsSync(path.join(dir, "نسخة.pptx")), [f.did, f.log]);
  is("  never saved without a place", /no place on the disk/.test(f.did[9]?.why ?? "") && f.did.length === 10, f.did);
  is("what is not there: said", /has no \[9\]/.test(run([{ do: "delete", slide: 2, shape: "9" }]).did[0]?.why ?? "") && /not a table/.test(run([{ do: "cell", slide: 2, shape: "1", row: 1, col: 1, text: "x" }]).did[0]?.why ?? "") && /stands nowhere/.test(run([{ do: "replace", find: "zebra", value: "" }]).did[0]?.why ?? ""));
  if (process.platform === "win32") is("no PowerPoint: said", run([LOOK], path.join(DATA_DIR, "apps", "powerpoint.ps1")).did[0]?.ok === false);
} else console.log("(no PowerShell here: the script is not tried)");

// ---- the work, with a model that is told what to say
const sh = (ref: string, kind: string, text: string) => ({ ref, kind, text, size: 30, at: [5, 5, 90, 15] });
const seen: SlidesDid = { do: "look", ok: true, doc: "offer.pptx", current: 2, slides: [{ n: 1, shapes: [sh("1", "title", "Our offer")] }, { n: 2, shapes: [sh("1", "title", "The price"), sh("2", "body", "100 a month")], notes: "hi" }, { n: 3, shapes: [sh("1", "title", "Thank you")] }] };
let steps: any[] = [], asked: Question[] = [], prompts: string[] = [];
setSlidesHand(async (a) => { steps.push(...a.steps); return a.steps.map((s: any) => (s.do === "look" ? seen : s.do === "copy" ? { do: "copy", ok: true, name: `${s.file}.pptx` } : { do: s.do, ok: true })); });
const win = { id: "7", title: "offer.pptx - PowerPoint", program: "powerpnt", front: true };
const go = (ask: string, answers: any[], yes = true, lang = "en") => { steps = []; asked = []; prompts = []; let i = 0; return askIn.run(async (q) => (asked.push(q), { ok: yes }), () => onSlides({ ask, before: "", lang, picture: false, online: "", say: () => {}, model: async (p: string) => (prompts.push(p), answers[Math.min(i++, answers.length - 1)]) } as any, win)); };
let r = await go("make this title bigger", [{ here: true, steps: [{ do: "format", shape: "1", grow: 10 }], done: true, say: "The title is bigger." }]);
is("done in one go, without a question, a copy first", r?.text === "The title is bigger." && !asked.length && prompts.length === 1 && steps.map((s) => s.do).join() === "look,copy,format" && steps[2].slide === 2 && /before Nabih/.test(r.copy ?? "") && /Slide 2 \(the one in front\)[\s\S]*\[1\] title, 30 pt/.test(prompts[0]), [r, asked, steps, prompts[0]?.slice(0, 1500)]);
r = await go("delete this slide", [{ here: true, steps: [{ do: "delete_slide" }], done: true, say: "Deleted." }], false);
is("  deleting is asked, with the title of the slide; no: nothing, no copy", asked.length === 1 && /slide 2: "The price"/.test(asked[0].detail) && r?.text === "Nothing was changed." && !steps.some((s) => s.do !== "look") && !r.copy, [r, asked, steps]);
r = await go("go to the last slide", [{ here: true, steps: [{ do: "go", slide: 3 }], done: true, say: "Here it is." }]);
is("  only shown: no copy, nothing said of saving", r?.text === "Here it is." && !r.copy && steps.map((s) => s.do).join() === "look,go", [r, steps]);
r = await go("make it nicer and save", [{ here: true, steps: [{ do: "background", color: "navy" }, { do: "save" }], done: true, say: "Saved." }]);
is("  saved when the user says so", r?.text === "Saved." && steps.at(-1).do === "save", [r, steps]);
r = await go("change the price", [{ here: true, steps: [], done: true, say: "Please provide the presentation file." }, { here: true, steps: [{ do: "text", shape: "2", text: "90 a month" }, { do: "save" }], done: true, say: "x" }, { here: true, steps: [{ do: "text", shape: "2", text: "90 a month" }], done: true, say: "It is 90 now." }]);
is("  asking for the file is sent back; not saved unasked", r?.text === "It is 90 now." && prompts.length === 3 && !steps.some((s) => s.do === "save"), [r, steps]);
r = await go("make it red", [{ here: true, steps: [], done: true, say: "I have changed the colour." }]);
is("  saying it without doing it is not told as done", /could not/.test(r?.text ?? "") && prompts.length === 3, r);
is("  about something else: goes on as usual", (await go("how old is the moon", [{ here: false, steps: [], done: true, say: "" }])) === null);
const many = Array.from({ length: 60 }, (_, i) => ({ n: i + 1, shapes: [sh("1", "title", `Title ${i + 1}`), sh("2", "body", "word ".repeat(60))] })), d = deck(many, 30, 6000);
is("a long presentation: the near slides whole, the others by their title, in their order", d.length < 9500 && /Slide 30 \(the one in front\)/.test(d) && /Slide 1: Title 1 \(not shown whole/.test(d) && d.indexOf("Slide 1:") < d.indexOf("Slide 29") && /Slide 60/.test(d), d.length);
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* a temporary folder */ }
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
