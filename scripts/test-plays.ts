/** npx tsx scripts/test-plays.ts (Windows): what plays on the computer is paused and played again, whatever program plays it. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

if (process.platform !== "win32") { console.log("only on Windows"); process.exit(0); }
const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih plays "));
process.env.NABIH_WORK_DIR = box;
const { onPc } = await import("../server/windows.ts");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${JSON.stringify(saw)}`); if (!ok) bad++; };
const media = async (what: string, value = "") => (await onPc({ steps: [{ do: "media", what, value }] }))[0];
// Two minutes of a low sound.
const rate = 8000, n = rate * 120, wav = Buffer.alloc(44 + n * 2);
wav.write("RIFF", 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(n * 2, 40);
for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round(6000 * Math.sin((i * 440 * 6.283) / rate)), 44 + i * 2);
fs.writeFileSync(path.join(box, "a.wav"), wav);
fs.writeFileSync(path.join(box, "a.html"), `<title>plays</title><audio id=a src=a.wav autoplay controls></audio><script>setInterval(()=>document.title=(a.paused?"paused":"on")+" "+a.currentTime.toFixed(1),300)</script>`);
const none = await media("pause");
is("nothing plays: no error", none.ok, none);
const edge = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles].map((d) => path.join(d ?? "", "Microsoft", "Edge", "Application", "msedge.exe")).find((f) => fs.existsSync(f));
const p = edge ? spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--no-first-run", "--autoplay-policy=no-user-gesture-required", "--new-window", String(pathToFileURL(path.join(box, "a.html")))], { stdio: "ignore" }) : null;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const title = async () => (await onPc({ steps: [{ do: "windows" }] }))[0].windows?.map((w) => w.title).find((t) => /^(paused|on) /.test(t)) ?? "";
for (let i = 0; i < 12 && !/^on [1-9]/.test(await title()); i++) await wait(1500);
await wait(4000);
const on = await title();
console.log("the page:", on);
if (/^on [1-9]/.test(on)) {
  const a = await media("pause"); await wait(1500);
  is("paused", a.ok && a.count === 1 && /^paused/.test(await title()), [a, await title()]);
  const b = await media("play"); await wait(1500);
  is("played again", b.ok && b.count === 1 && /^on/.test(await title()), [b, await title()]);
} else console.log("no sound can be played on this computer: only the call was tried");
// ---- The mouse is over a small window that covers the page: the page scrolls, not that window, and the mouse is back after
if (edge) {
  fs.writeFileSync(path.join(box, "long.html"), `<title>long 0</title><body style="height:9000px"><script>setInterval(()=>document.title="long "+Math.round(scrollY),200)</script>`);
  spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--new-window", String(pathToFileURL(path.join(box, "long.html")))], { stdio: "ignore" });
  const page = async () => (await onPc({ steps: [{ do: "windows" }] }))[0].windows?.find((w) => /^long \d/.test(w.title));
  for (let i = 0; i < 12 && !(await page()); i++) await wait(1500);
  const cover = spawn("powershell", ["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $f = New-Object Windows.Forms.Form; $f.TopMost = $true; $f.Text = 'cover'; $f.StartPosition = 'Manual'; $f.Location = New-Object Drawing.Point(300,250); $f.Size = New-Object Drawing.Size(260,260); $f.Add_Shown({ [Windows.Forms.Cursor]::Position = New-Object Drawing.Point(420,380) }); $t = New-Object Windows.Forms.Timer; $t.Interval = 40000; $t.Add_Tick({ $f.Close() }); $t.Start(); [Windows.Forms.Application]::Run($f)"], { stdio: "ignore" });
  await wait(4000);
  const w = await page();
  const s = w ? await onPc({ window: w.id, program: w.program, steps: [{ do: "scroll", lines: 5 }] }) : [];
  await wait(900);
  const now = (await page())?.title ?? "";
  is("the page behind scrolls while the mouse is over another window", s[0]?.ok && parseInt(now.slice(5), 10) > 100, [w?.title, now, s]);
  cover.kill();
}
// ---- A page with answers to tick and a message to write: what is ticked is seen, the page notices the text
if (edge) {
  fs.writeFileSync(path.join(box, "quiz.html"), `<title>quiz page</title><p>Question 1</p><label><input type=radio name=a>sides</label><label><input type=radio name=a>shades</label><label><input type=checkbox>agree to rules</label><div id=m contenteditable role=textbox aria-label="Type a message" style="border:1px solid;height:60px"></div><button id=s disabled>Go now</button><p id=o>nothing</p><script>m.addEventListener("input",()=>{s.disabled=!m.innerText.trim();o.textContent="heard "+m.innerText.trim()});m.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();o.textContent="sent "+m.innerText.trim();m.innerText=""}})</script>`);
  spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--new-window", String(pathToFileURL(path.join(box, "quiz.html")))], { stdio: "ignore" });
  const { control_windows } = await import("../server/windows.ts"), { askIn } = await import("../server/folder.ts");
  const use = async (steps: object[]) => (await askIn.run((async () => ({ ok: true })) as any, () => control_windows({ window: "quiz page", steps }))).text;
  let t = "";
  for (let i = 0; i < 12 && !/RadioButton "shades/.test(t); i++) { await wait(1500); t = await use([{ do: "read" }]); }
  const ref = (re: RegExp) => new RegExp(`\\[(e\\d+)\\] ${re.source}`).exec(t)?.[1];
  is("answers that are not ticked are seen so", /RadioButton "shades" \(not ticked\)|RadioButton "shades".*\(not ticked\)/.test(t), t.slice(-900));
  const c = await use([{ do: "click", ref: ref(/RadioButton "shades/) }, { do: "click", ref: ref(/CheckBox "agree/) }]);
  is("a click ticks them, and it is told", /"shades".*\(ticked\)/.test(c) && /"agree to rules".*\(ticked\)/.test(c), c.slice(0, 900));
  const w1 = await use([{ do: "type", ref: ref(/\w+ "Type a message"/), text: "السلام hello" }]), seenNow = await use([{ do: "wait", seconds: 1 }, { do: "read" }]);
  is("the page notices a text that is written", /heard السلام hello/.test(seenNow), [w1.slice(0, 500), seenNow.slice(-700)]);
  await use([{ do: "keys", keys: ["enter"] }]);
  is("and sends it with Enter", /sent السلام hello/.test(await use([{ do: "wait", seconds: 1 }, { do: "read" }])));
}
// ---- A page of chats as WhatsApp makes them: no buttons, names that are clicked, a field that comes after a long list
if (edge) {
  fs.writeFileSync(path.join(box, "chats.html"), `<title>chats page</title><div id=l></div><div id=c></div><script>for(let i=0;i<150;i++){const d=document.createElement("div"),n=i==120?"Sara Example":"Person number "+i;d.innerHTML="<div><span>"+n+"</span></div><div><span>last message of a long talk "+i+"</span></div>";d.onmousedown=()=>{l.style.display="none";c.innerHTML="<header><span>Talk with "+n+"</span></header><div contenteditable role=textbox aria-label='Type a message' style='border:1px solid;height:50px'></div><p id=o>nothing sent</p>";c.querySelector("[role]").onkeydown=e=>{if(e.key=="Enter"){e.preventDefault();o.textContent="sent: "+e.target.innerText.trim();e.target.innerText=""}}};l.append(d)}</script>`);
  spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--new-window", String(pathToFileURL(path.join(box, "chats.html")))], { stdio: "ignore" });
  const { control_windows } = await import("../server/windows.ts"), { askIn } = await import("../server/folder.ts");
  const use = async (steps: object[]) => (await askIn.run((async () => ({ ok: true })) as any, () => control_windows({ window: "chats page", steps }))).text;
  let t = "";
  for (let i = 0; i < 12 && !/Window "chats page/.test(t); i++) { await wait(1500); t = await use([{ do: "read" }]); }
  is("the first reading of the page has its content", /Person number 0/.test(t) && /more things of the page are not on the screen/.test(t), t.slice(0, 1500));
  t = await use([{ do: "read", find: "Sara Example" }]);
  const who = /\[(e\d+)\] \w+ "Sara Example/.exec(t)?.[1];
  is("a name far down in the list has its number", who, t.slice(0, 900));
  t = await use([{ do: "click", ref: who }]);
  const box2 = /\[(e\d+)\] \w+ "Type a message"/.exec(t)?.[1];
  is("a click on the name opens the talk, and its field is told", /Talk with Sara Example/.test(t) && box2, t.slice(0, 1200));
  await use([{ do: "type", ref: box2, text: "hello from here" }]);
  await use([{ do: "keys", keys: ["enter"] }]);
  t = await use([{ do: "read" }]);
  is("written and sent", /sent: hello from here/.test(t), t.slice(-900));
  // An editor that takes nothing: never told as written, and Enter is not pressed.
  fs.writeFileSync(path.join(box, "deaf.html"), `<title>deaf page</title><div id=m contenteditable role=textbox aria-label="Type a message" style="border:1px solid;height:50px"></div><p id=o>nothing sent</p><script>m.addEventListener("beforeinput",e=>e.preventDefault());m.addEventListener("paste",e=>e.preventDefault());m.addEventListener("keydown",e=>{if(e.key=="Enter")o.textContent="sent an empty one"})</script>`);
  spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--new-window", String(pathToFileURL(path.join(box, "deaf.html")))], { stdio: "ignore" });
  const deaf = async (steps: object[]) => (await askIn.run((async () => ({ ok: true })) as any, () => control_windows({ window: "deaf page", steps }))).text;
  t = "";
  for (let i = 0; i < 12 && !/Type a message/.test(t); i++) { await wait(1500); t = await deaf([{ do: "read" }]); }
  const d = await deaf([{ do: "type", ref: /\[(e\d+)\] \w+ "Type a message"/.exec(t)?.[1], text: "lost words", enter: true }]);
  is("a text that did not go in is told so, and not sent", /^ERROR/.test(d) && /NOT in the field/.test(d) && !/sent an empty one/.test(await deaf([{ do: "read" }])), d);
}
// ---- Carried with the mouse (both ways pages do it), a slider, a menu that only opens under the mouse
if (edge) {
  fs.writeFileSync(path.join(box, "cards.html"), `<title>cards page</title><style>div{border:1px solid;padding:12px;margin:6px;width:260px;user-select:none}#menu ul{display:none}#menu:hover ul{display:block}</style>
<div id=a draggable=true>Card one</div><div id=z>Drop zone</div><div id=k>Loose card</div><div id=q>Other place</div><input id=r type=range min=0 max=200 value=40 aria-label=Loudness style="width:300px"><p id=v>loud 40</p><p id=o>nothing moved</p><p id=p>nothing carried</p>
<div id=menu><span>More things</span><ul><li><button id=b>Hidden choice</button></ul></div><p id=h>not chosen</p>
<script>a.ondragstart=e=>e.dataTransfer.setData("text","one");z.ondragover=e=>e.preventDefault();z.ondrop=e=>{e.preventDefault();o.textContent="dropped "+e.dataTransfer.getData("text")};
let on=0,far=0;k.onmousedown=()=>{on=1;far=0};onmousemove=()=>{if(on)far++};onmouseup=e=>{if(on&&far>5&&q.contains(e.target))p.textContent="carried to other place";on=0};
r.oninput=()=>v.textContent="loud "+r.value;b.onclick=()=>h.textContent="chosen now"</script>`);
  spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--new-window", String(pathToFileURL(path.join(box, "cards.html")))], { stdio: "ignore" });
  const { control_windows } = await import("../server/windows.ts"), { askIn } = await import("../server/folder.ts");
  const use = async (steps: object[]) => (await askIn.run((async () => ({ ok: true })) as any, () => control_windows({ window: "cards page", steps }))).text;
  let t = "";
  for (let i = 0; i < 12 && !/Card one/.test(t); i++) { await wait(1500); t = await use([{ do: "read" }]); }
  const ref = (name: string) => new RegExp(`\\[(e\\d+)\\] \\w+ "${name}`).exec(t)?.[1];
  const again = () => use([{ do: "wait", seconds: 0.5 }, { do: "read" }]);
  const d1 = await use([{ do: "drag", ref: ref("Card one"), to: ref("Drop zone") }]);
  is("a card is dropped where it belongs", /dropped one/.test(await again()), [t.slice(0, 1200), d1.slice(0, 500)]);
  const d2 = await use([{ do: "drag", ref: ref("Loose card"), to: ref("Other place") }]);
  is("and in a page that follows the mouse itself", /carried to other place/.test(await again()), d2.slice(0, 500));
  const fast = Date.now();
  await use([{ do: "drag", ref: ref("Loose card"), to: ref("Other place") }]);
  is("  quickly", Date.now() - fast < 4000, Date.now() - fast);
  const d3 = await use([{ do: "drag", ref: ref("Loudness"), x: 80 }]), loud = Number(/loud (\d+)/.exec(await again())?.[1]);
  is("a slider goes where it is asked", loud >= 150 && loud <= 170, [loud, d3.slice(0, 500)]);
  const at = Date.now();
  for (let i = 0; i < 5; i++) await onPc({ steps: [{ do: "under" }] });
  is("asking Windows is quick once it is started", Date.now() - at < 5000, `${Math.round((Date.now() - at) / 5)} ms each`);
  // Something that comes late: waited for, not longer
  const t0 = Date.now(), u = await use([{ do: "wait", until: "loud 160", seconds: 8 }]), t1 = Date.now(), g = await use([{ do: "wait", gone: "loud 160", seconds: 2 }]);
  is("waits for a text, and tells when it does not come", /"loud 160" is there/.test(u) && t1 - t0 < 6000 && /is still there after 2 s/.test(g), [t1 - t0, Date.now() - t1, u.slice(0, 200), g.slice(0, 200)]);
  is("the menu is closed before", !/Hidden choice/.test(t));
  const d4 = await use([{ do: "hover", ref: ref("More things") }]), hidden = /\[(e\d+)\] Button "Hidden choice/.exec(d4)?.[1];
  is("a menu opens under the mouse and is told", hidden, d4.slice(0, 700));
  const d5 = await use([{ do: "click", ref: hidden }]);
  is("  and is clicked", /chosen now/.test(await again()), d5.slice(0, 500));
  const before = fs.readdirSync(os.tmpdir()).filter((f) => /^nabih-look-/.test(f)).length, shot = await askIn.run((async () => ({ ok: true })) as any, () => control_windows({ window: "cards page", steps: [{ do: "picture" }] }));
  is("its picture is seen, and no file stays", (shot.images?.[0]?.length ?? 0) > 5000 && !shot.links?.length && fs.readdirSync(os.tmpdir()).filter((f) => /^nabih-look-/.test(f)).length === before, shot.text);
}
// ---- Several things in one drag, and lines drawn with the mouse
if (edge) {
  fs.writeFileSync(path.join(box, "many.html"), `<title>many page</title><style>div{border:1px solid;padding:10px;margin:5px;width:260px;user-select:none}.on{background:#9cf}</style>
<div class=i>File one</div><div class=i>File two</div><div class=i>File three</div><div id=z>Folder place</div><p id=o>nothing moved</p><canvas id=c role=img aria-label="Drawing sheet" width=300 height=200 style="border:1px solid"></canvas><p id=n>no line</p><canvas id=dead role=img aria-label="Dead sheet" width=200 height=80 style="border:1px solid"></canvas>
<script>const l=[...document.querySelectorAll(".i")];let on=0;for(const d of l)d.onmousedown=e=>{if(e.ctrlKey){d.classList.toggle("on");return}if(!d.classList.contains("on")){l.forEach(x=>x.classList.remove("on"));d.classList.add("on")}on=1};
let far=0,k=0,p=[];const g=c.getContext("2d");g.lineWidth=3;onmousemove=e=>{if(on)far++;if(k){const q=p[p.length-1];g.beginPath();g.moveTo(q[0],q[1]);g.lineTo(e.offsetX,e.offsetY);g.stroke();p.push([e.offsetX,e.offsetY])}};onmouseup=e=>{if(on&&far>3&&e.target===z)o.textContent="moved: "+l.filter(x=>x.classList.contains("on")).map(x=>x.textContent).join(" + ");on=far=0;if(k){lines++;const w=Math.max(...p.map(q=>q[0]))-Math.min(...p.map(q=>q[0]));n.textContent="lines "+lines+" wide "+Math.round(w)+" points "+p.length}k=0};let lines=0;c.onmousedown=e=>{k=1;p=[[e.offsetX,e.offsetY]]}</script>`);
  spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--new-window", String(pathToFileURL(path.join(box, "many.html")))], { stdio: "ignore" });
  const { control_windows } = await import("../server/windows.ts"), { askIn } = await import("../server/folder.ts");
  const use = async (steps: object[]) => (await askIn.run((async () => ({ ok: true })) as any, () => control_windows({ window: "many page", steps }))).text;
  let t = "";
  for (let i = 0; i < 12 && !/File one/.test(t); i++) { await wait(1500); t = await use([{ do: "read" }]); }
  const ref = (name: string) => new RegExp(`\\[(e\\d+)\\] \\w+ "${name}`).exec(t)?.[1], again = () => use([{ do: "wait", seconds: 0.5 }, { do: "read" }]);
  const m = await use([{ do: "drag", ref: `${ref("File one")}, ${ref("File three")}`, to: ref("Folder place") }]);
  is("two files are carried together", /moved: File one \+ File three/.test(await again()), [t.slice(0, 900), m.slice(0, 500)]);
  const w = await use([{ do: "draw", ref: ref("Drawing sheet"), strokes: [[[10, 10], [90, 10]], { shape: "circle", x: 50, y: 50, r: 25 }] }]), a = await again(), wide = Number(/lines 2 wide (\d+)/.exec(a)?.[1]);
  is("a line and a circle are drawn", wide > 80 && wide < 125, [wide, w.slice(0, 500), a.slice(-500)]);
  is("  and seen on the sheet", /Drawn: (9\d|100)% of the lines/.test(w), w.slice(0, 500));
  const x = await use([{ do: "draw", ref: ref("Dead sheet"), strokes: [[[10, 10], [90, 80]]] }]);
  is("  a sheet that takes no line: said", /^ERROR[\s\S]*NOTHING was drawn/.test(x), x.slice(0, 500));
}
// ---- Paint itself: a house on its white sheet, nothing is told of where it is
{
  const { control_windows } = await import("../server/windows.ts"), { askIn } = await import("../server/folder.ts"), use = async (a: object) => (await askIn.run((async () => ({ ok: true })) as any, () => control_windows(a as any))).text;
  const o = await use({ steps: [{ do: "open", what: "mspaint" }] });
  if (/Paint" is open|Paint[^"]*"[^"]* is open/i.test(o)) {
    await wait(2500);
    const house = [[[20, 85], [20, 45], [50, 15], [80, 45], [80, 85], [20, 85]], { shape: "rect", x: 45, y: 62, w: 10, h: 23 }, { shape: "circle", x: 90, y: 12, r: 7 }], d = await use({ window: "Paint", steps: [{ do: "draw", strokes: house }] });
    is("a house is drawn in Paint", /Drawn: (\d\d|100)% of the lines/.test(d), [o.slice(0, 300), d.slice(0, 1500)]);
    const p = await use({ window: "Paint", steps: [{ do: "put", chart: { kind: "bar", title: "Sales", labels: ["Jan", "Feb"], series: [{ values: [12, 15] }] } }] });
    is("a chart is put in Paint", !/^ERROR/.test(p), p.slice(0, 800));
  } else console.log("--   Paint is not on this Windows: not tried", o.slice(0, 200));
  spawn("taskkill", ["/im", "mspaint.exe", "/f"], { stdio: "ignore" });
}
// ---- Full screen with the key of the player, and out of it
if (edge) {
  fs.writeFileSync(path.join(box, "tube.html"), `<title>Song of the test - YouTube</title><body style="background:#333"><script>addEventListener("keydown",e=>{if(e.key==="f")document.fullscreenElement?document.exitFullscreen():document.body.requestFullscreen()})</script>`);
  spawn(edge, [`--user-data-dir=${path.join(box, "profile")}`, "--new-window", String(pathToFileURL(path.join(box, "tube.html")))], { stdio: "ignore" });
  const { fullScreen } = await import("../server/inFront.ts");
  const on = await fullScreen({ title: "Song of the test", opened: true });
  const again = await fullScreen({});
  is("a video goes full screen, and stays so when asked again", on && again, [on, again]);
  is("and out of it", await fullScreen({ off: true }), (await onPc({ steps: [{ do: "under" }] }))[0].windows);
}
// ---- A program is opened: known as soon as its window is there; and a click costs little
{
  const { control_windows } = await import("../server/windows.ts"), { askIn } = await import("../server/folder.ts"), use = async (a: object) => (await askIn.run((async () => ({ ok: true })) as any, () => control_windows(a as any))).text;
  const at = Date.now(), o = await use({ steps: [{ do: "open", what: "notepad" }] }), ms = Date.now() - at;
  is("notepad is open", /^"[^"]*(Notepad|Untitled)[^"]*" is open/i.test(o), [ms, o.slice(0, 900)]);
  const t2 = Date.now(), k = await use({ window: "notepad", steps: [{ do: "keys", keys: ["a", "b"] }] });
  is("two keys in it, and seen", /ab/.test(k), [Date.now() - t2, k.slice(0, 400)]);
  spawn("taskkill", ["/im", "notepad.exe", "/f"], { stdio: "ignore" });
}
const v = await media("volume", "-4");
is("the volume", v.ok && v.count === 1, v);
if (p?.pid) spawn("taskkill", ["/pid", String(p.pid), "/t", "/f"], { stdio: "ignore" });
await wait(1000);
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
