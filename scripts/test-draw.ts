/** npx tsx scripts/test-draw.ts: drawing in Paint is believed only when it is seen on the sheet; charts go into what is open, to scale. */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { DATA_DIR, WORK } from "../server/config.ts";
import { notDrawn } from "../server/didIt.ts";
import { askIn } from "../server/folder.ts";
import { saysDone } from "../server/followUp.ts";
import { chartOf, chartPicture, setChartDraw } from "../server/liveChart.ts";
import { PAINTS, drawAsk, sheetIn } from "../server/sheet.ts";
import { checkedSlide, onSlides, setSlidesHand } from "../server/slidesLive.ts";
import { control_windows, setPc } from "../server/windows.ts";
import { onWord, setWordHand, checkedWord } from "../server/wordLive.ts";

fs.mkdirSync(WORK, { recursive: true });
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1800)}`); if (!ok) bad++; };
const yes = <T>(f: () => Promise<T>) => askIn.run(async () => ({ ok: true }), f), wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---- when
for (const t of ["draw a house in paint", "draw me a cat", "paint a tree", "dessine une maison", "ارسم منزلا"]) is(`a drawing: ${t}`, drawAsk(t));
for (const t of ["open paint", "write a letter", "رسم بياني للمبيعات", "close the window"]) is(`no drawing: ${t}`, !drawAsk(t));

for (const t of ["I have clicked the button.", "I've filled in the form.", "J'ai dessiné une maison.", "لقد رسمت منزلا."]) is(`says that it was done: ${t}`, saysDone(t));
for (const t of ["The page is about a house.", "I have looked at the page: it is about cats.", "I have read it."]) is(`says nothing was changed: ${t}`, !saysDone(t));

// ---- the sheet
const W = 1000, H = 700;
function screen(dark: boolean, f?: (x: any) => void) {
  const c = createCanvas(W, H), x = c.getContext("2d");
  x.fillStyle = dark ? "#1f1f1f" : "#f3f3f3"; x.fillRect(0, 0, W, H);
  x.fillStyle = "#fff"; x.fillRect(60, 40, 40, 20); x.fillRect(150, 200, 700, 440);
  f?.(x);
  return c;
}
const found = (c: any) => sheetIn(c.getContext("2d").getImageData(0, 0, W, H).data, W, H), near = (a: any) => a && a.x >= 150 && a.x < 166 && a.y >= 200 && a.y < 216 && a.x + a.w <= 850 && a.x + a.w > 830 && a.y + a.h <= 640 && a.y + a.h > 620;
is("the white sheet, in a dark and in a light program", near(found(screen(true))) && near(found(screen(false))), [found(screen(true)), found(screen(false))]);
is("  with a drawing on it", near(found(screen(false, (x) => { x.lineWidth = 6; x.strokeRect(300, 300, 300, 200); x.beginPath(); x.moveTo(300, 300); x.lineTo(450, 220); x.lineTo(600, 300); x.stroke(); x.fillStyle = "#c00"; x.fillRect(320, 320, 100, 100); }))));
is("  none: said", !sheetIn(createCanvas(300, 300).getContext("2d").getImageData(0, 0, 300, 300).data, 300, 300));

// ---- the tool, with a stand-in for Windows
let sent: any[] = [], seen = 97;
const pcs = (program: string) => setPc(async (a: any) => a.steps.map((s: any) => {
  if (s.do === "windows" || s.do === "under") return { do: s.do, ok: true, own: [], windows: [{ id: "5", title: "Untitled - Paint", program, front: true }] };
  sent.push(s);
  if (s.do === "put_picture") s.there = fs.existsSync(s.file);
  if (s.do === "grab") { fs.writeFileSync(s.file, screen(true).toBuffer("image/png")); return { do: "grab", ok: true, x: 100, y: 50 }; }
  return { do: s.do, ok: true, title: "Untitled - Paint", ...(s.do === "draw" ? { count: seen } : {}), elements: [{ id: "a", role: "Button", name: "Brushes", value: "", depth: 1, off: false, enabled: true, password: false }] };
}) as any);
pcs("mspaint");
is("Paint draws on a sheet", PAINTS.test("mspaint") && !PAINTS.test("winword"));
const house = [[[20, 80], [20, 40], [50, 15], [80, 40], [80, 80], [20, 80]], { shape: "rect", x: 45, y: 60, w: 10, h: 20 }, { shape: "circle", x: 88, y: 12, r: 6 }], use = (steps: object[]) => yes(() => control_windows({ window: "Paint", steps }));
let r = await use([{ do: "draw", strokes: house }]), d = sent.find((s) => s.do === "draw");
is("drawn without a number: on the sheet that was found, where it is on the screen", near({ ...d?.area, x: d?.area.x - 100, y: d?.area.y - 50 }) && d.strokes.length === 3 && /97% of the lines are seen/.test(r.text) && !/ERROR/.test(r.text), [r.text, d]);
seen = 0; r = await use([{ do: "draw", strokes: house }]);
is("nothing on the sheet: an error, never 'Done'", /^ERROR[\s\S]*NOTHING was drawn/.test(r.text) && !/Done:/.test(r.text), r.text);
is("  and the work is not finished", notDrawn([{ name: "control_windows", args: { steps: [{ do: "draw" }] }, ok: false, text: r.text }]) && notDrawn([{ name: "control_windows", args: { steps: [{ do: "open", what: "mspaint" }] }, ok: true, text: "open" }]) && !notDrawn([{ name: "control_windows", args: { steps: [{ do: "draw" }] }, ok: true, text: "Drawn: 97% of the lines are seen on the sheet." }]));
const png = createCanvas(40, 20).toBuffer("image/png");
setChartDraw(async () => ({ png, width: 40, height: 20 }));
const chart = { kind: "bar", title: "Sales", labels: ["Jan", "Feb"], series: [{ name: "2026", values: [12, 15] }] };
sent = []; r = await use([{ do: "put", chart }]); const put = sent.find((s) => s.do === "put_picture");
is("a chart is put in, its file is removed after", put?.there && !fs.existsSync(put.file) && /put the chart "Sales"/.test(r.text), [r.text, put]);
is("  a picture from outside the folder is refused", /^ERROR/.test((await use([{ do: "put", file: "/etc/hosts" }])).text));

// ---- the chart
const c = chartOf(chart) as any;
is("a chart is checked", c.type === "bar" && /one value for each label/.test(chartOf({ ...chart, labels: ["a"] }) as string) && /figures only/.test(chartOf({ ...chart, series: [{ values: ["x", 1] }] }) as string) && (chartOf({ labels: ["a", "b"], series: [1, "2"] }) as any).series[0].values.join() === "1,2" && (chartOf({ labels: ["a"], values: ["1 200,50"] }) as any).series[0].values[0] === 1200.5 && /above 0/.test(chartOf({ kind: "pie", labels: ["a", "b"], series: [{ values: [-1, 2] }] }) as string));
const svg = chartPicture(c), bars = [...svg.matchAll(/height="([\d.]+)" rx="4"/g)].map((m) => Number(m[1]));
is("  drawn to scale, with its title and figures", bars.length === 2 && Math.abs(bars[0] / bars[1] - 12 / 15) < 0.01 && /Sales/.test(svg) && />12</.test(svg) && />15</.test(svg), [bars, svg.slice(0, 500)]);

// ---- in Word and PowerPoint
const work = (ask: string, a: object) => ({ ask, before: "", lang: "en", picture: false, online: "", model: async () => a, say: () => {} }) as any, win = { id: "1", title: "x", program: "x", front: true };
is("their steps are checked", typeof checkedWord({ do: "chart", labels: [] }) === "string" && (checkedWord({ do: "chart", ...chart }) as any).made.title === "Sales" && (checkedSlide({ do: "chart", ...chart }, 3, 2) as any).slide === 2);
let got: any[] = [];
setSlidesHand(async (a) => a.steps.map((s: any) => (got.push({ ...s, there: s.file && fs.existsSync(s.file) }), s.do === "look" ? { do: "look", ok: true, doc: "a.pptx", current: 1, slides: [{ n: 1, shapes: [] }] } : { do: s.do, ok: true, name: "x" })));
const p = await yes(() => onSlides(work("add a chart of the sales: Jan 12, Feb 15", { here: true, steps: [{ do: "chart", ...chart, x: 10, y: 20, w: 60 }], done: true, say: "The chart is on the slide." }), win)), pic = got.find((s) => s.do === "picture");
is("a chart on the slide in front", p?.text === "The chart is on the slide." && pic?.there && pic.w === 60 && pic.slide === 1 && !fs.existsSync(pic.file), [p, got]);
got = [];
setWordHand(async (a: any) => a.steps.map((s: any) => (got.push({ ...s, there: s.file && fs.existsSync(s.file) }), s.do === "look" ? { do: "look", ok: true, doc: "a.docx", cursor: 1, docs: [], shown: { from: 1, total: 1, lines: [{ n: 1, text: "Sales" }] } } : { do: s.do, ok: true, name: "x" })) as any);
const q = await yes(() => onWord(work("add a chart of the sales: Jan 12, Feb 15", { here: true, steps: [{ do: "chart", ...chart, at: 1 }], done: true, say: "The chart is in the document." }), win)), pw = got.find((s) => s.do === "picture");
is("a chart in the document", q?.text === "The chart is in the document." && pw?.there && pw.at === "1" && !fs.existsSync(pw.file), [q, got]);

// ---- how much of the lines is seen: the code of the script itself
const shell = process.platform === "win32" ? "powershell.exe" : "pwsh", real = fs.readFileSync(path.join(DATA_DIR, "apps", "pc.ps1"), "utf-8").replace(/\r\n/g, "\n");
// PowerShell runs every part of a switch that fits: a name used twice does two things.
for (const n of fs.readdirSync(path.join(DATA_DIR, "apps")).filter((f) => f.endsWith(".ps1"))) {
  const names = [...fs.readFileSync(path.join(DATA_DIR, "apps", n), "utf-8").matchAll(/^ {12,16}'(\w+)' \{/gm)].map((m) => `${m[0].search(/'/)}${m[1]}`), twice = names.filter((x, i) => names.indexOf(x) !== i);
  is(`${n}: each step has one meaning`, names.length > 3 && !twice.length, [names.length, twice]);
}
is("the script: only plain letters", /^[\x00-\x7f]*$/.test(real));
if (!spawnSync(shell, ["-NoProfile", "-c", "1"]).error) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nabih draw ")), "a.ps1"), code = /public static int Seen[\s\S]*?\n\}\n/.exec(real)![0];
  fs.writeFileSync(f, `Add-Type -Namespace T -Name S -MemberDefinition @'\n${code}'@\n$a = New-Object 'int[]' 10000; $b = New-Object 'int[]' 10000; for ($i = 20; $i -lt 60; $i++) { $b[50 * 100 + $i] = 0xFFFFFF }\n$x = 20..59; $y = @(50) * 40; $z = @(20) * 40\n"$([T.S]::Seen($a, $b, 100, 100, $x, $y, 4)) $([T.S]::Seen($a, $a, 100, 100, $x, $y, 4)) $([T.S]::Seen($a, $b, 100, 100, $x, $z, 4)) $([T.S]::Seen($a, $b, 100, 100, (40..79), $y, 4))"`);
  const o = spawnSync(shell, ["-NoProfile", "-File", f], { encoding: "utf-8" });
  const n = o.stdout.trim().split(" ").map(Number);
  is("a drawn line: all of it; no line, or one elsewhere: nothing; the half: the half", n[0] === 100 && n[1] === 0 && n[2] === 0 && n[3] > 45 && n[3] < 65, [o.stdout, o.stderr.slice(0, 900)]);
}
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
