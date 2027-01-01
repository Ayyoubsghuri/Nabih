/**
 * npx tsx scripts/test-browser-helper.ts: the helper in the browser, for real: Chromium with the extension of data/browser, and pages that are
 * hard to read through a window: endless lists, lists that forget, a part that scrolls by itself, frames, overlays. Linux: xvfb-run -a.
 */
import fs from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { WebSocket } from "ws";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih helper "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_HELPER_DIR = path.join(box, "ext");
const { startServer } = await import("../server/app.ts"), { prepareHelper, helperState } = await import("../server/browserHelper.ts"), { control_windows, setPc } = await import("../server/windows.ts"), { askIn } = await import("../server/folder.ts");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${process.env.TIMES ? `${Math.round(performance.now() / 100) / 10}s ` : ""}${what} ${ok ? "" : (typeof saw === "string" ? saw : JSON.stringify(saw)).slice(0, 2500)}`); if (!ok) bad++; };
const until = async (f: () => unknown, ms = 15_000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((ok) => setTimeout(ok, 100))) if (await f()) return true; return false; };

const PAGES: Record<string, string> = {
  shop: `<title>Shop</title><h1>Shop</h1><div id=l></div><script>let n=0;const more=()=>{for(let i=0;i<20&&n<200;i++){n++;const d=document.createElement("article");d.style="height:120px;border:1px solid #ccc";d.innerHTML="<h3>Lamp model "+n+"</h3><p>"+(n*3)+" MAD</p><button onclick=\\"document.title='Added "+n+"';this.textContent='In the basket'\\">Add to basket</button>";l.append(d)}};more();let busy=0;addEventListener("scroll",()=>{if(!busy&&innerHeight+scrollY>document.body.scrollHeight-200&&n<200){busy=1;setTimeout(()=>{more();busy=0},250)}})</script>`,
  chat: `<title>Chats</title><body style="margin:0;overflow:hidden"><div style="height:60px"><input aria-label="Search chats"></div><div id=v style="height:400px;overflow-y:auto;position:relative"><div style="height:30000px"></div></div><script>const draw=()=>{v.querySelectorAll(".r").forEach(x=>x.remove());const a=Math.floor(v.scrollTop/60);for(let i=a;i<a+8&&i<500;i++){const d=document.createElement("div");d.className="r";d.style="position:absolute;height:60px;cursor:pointer;left:0;right:0;top:"+i*60+"px";d.textContent=i==321?"Élodie أحمد":"Person "+i;d.onclick=()=>document.title="Open "+d.textContent;v.append(d)}};v.onscroll=draw;draw()</script>`,
  form: `<title>Form</title><body><div id=over style="position:fixed;inset:0;background:#0008"><div style="background:#fff">We use cookies <button onclick="over.remove()">Accept</button></div></div>
<form onsubmit="event.preventDefault();document.title='Sent '+new FormData(this).get('name')"><label>Full name <input name=name id=nm></label><label>City <select name=city><option>Rabat<option>Fès<option>Oujda</select></label><label><input type=checkbox name=ok>I agree to the rules</label><input type=password aria-label=Password value=hunter2><input autocomplete=cc-number aria-label="Card number" value=4111111111111111><input type=date aria-label=Day><button>Send it</button></form>
<div contenteditable role=textbox aria-label="Write a message" style="min-height:30px">old</div><a href="/shop" target=_blank>Open the shop</a><button disabled>Not yet</button><div id=host></div><iframe src="/inner" style="width:500px;height:150px"></iframe><button onclick="">Does nothing</button><script>host.attachShadow({mode:"open"}).innerHTML='<button onclick="document.title=\\'Shadow\\'">In the shadow</button>';
// As React does: only what comes as an event counts.
let v="";nm.addEventListener("input",e=>{v=e.target.value;setTimeout(()=>{nm.value=v})});</script>`,
  // As on YouTube: the comments come late, only when one is there; a box stands for the field, the button is off until something is written.
  watch: `<title>A film</title><h1>A film</h1><div style="height:1500px">player</div><div id=c style="min-height:200px">Loading</div><div style="height:900px">end</div><script>new IntersectionObserver((e,o)=>{if(!e[0].isIntersecting)return;o.disconnect();setTimeout(()=>{c.innerHTML='<h2>12 Comments</h2><div id=ph role=textbox tabindex=0 aria-label="Add a comment...">Add a comment...</div><p>Great film</p>';ph.onclick=()=>{ph.outerHTML='<div id=f contenteditable role=textbox aria-label="Add a comment..."></div><button id=b aria-label="Comment" disabled>Comment</button>';f.focus();f.oninput=()=>{b.disabled=!f.innerText.trim()};b.onclick=()=>{document.title="Posted "+f.innerText}}},500)}).observe(c)</script>`,
  // A list the page draws itself, a menu that comes late, ticks, a radio.
  booking: `<title>Booking</title><label>First name <input id=a></label><label>Phone <input id=b></label><label>Secret <input type=password id=pw></label>
<div role=combobox tabindex=0 aria-expanded=false aria-controls=ls aria-label="Country" id=co onclick="ls.hidden=!ls.hidden;this.setAttribute('aria-expanded',!ls.hidden)">Choose</div><ul role=listbox id=ls hidden><li role=option>Spain<li role=option>Morocco<li role=option>France</ul>
<label><input type=checkbox id=ok> Window seat</label><label><input type=radio name=r value=1> One way</label><label><input type=radio name=r value=2 id=two> Return trip</label>
<button onclick="setTimeout(()=>{m.hidden=false},500)">More</button><div id=m hidden><button onclick="document.title='Shared'">Share link</button><button onclick="document.title='Gone'">Delete</button></div><button>Twin</button><button>Twin</button>
<script>for(const o of ls.children)o.onclick=e=>{co.textContent=o.textContent;co.setAttribute("aria-label","Country");ls.hidden=true;co.setAttribute("aria-expanded",false)}</script>`,
  film: `<title>Film</title><audio muted loop id=x src="/sound"></audio><p>A film</p>`,
  inner: `<title>in</title><button onclick="this.textContent='Frame pressed'">Inside the frame</button>`,
};
const SOUND = (() => { const n = 8000 * 120, b = Buffer.alloc(44 + n, 128); b.write("RIFF", 0); b.writeUInt32LE(36 + n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write("data", 36); b.writeUInt32LE(n, 40); return b; })();
const site = http.createServer((q, r) => { if (q.url === "/sound") { const m = /bytes=(\d+)-/.exec(q.headers.range ?? ""), from = Number(m?.[1] ?? 0); r.writeHead(m ? 206 : 200, { "Content-Type": "audio/wav", "Accept-Ranges": "bytes", "Content-Length": SOUND.length - from, ...(m ? { "Content-Range": `bytes ${from}-${SOUND.length - 1}/${SOUND.length}` } : {}) }); return void r.end(SOUND.subarray(from)); } r.setHeader("Content-Type", "text/html; charset=utf-8"); r.end(`<!doctype html>${PAGES[q.url!.slice(1)] ?? "<title>none</title>"}`); });
await new Promise<void>((ok) => site.listen(0, "127.0.0.1", ok));
const at = `http://127.0.0.1:${(site.address() as any).port}`, port = await startServer({ port: 0, production: true });
is("nothing is written before the user adds it", !fs.existsSync(process.env.NABIH_HELPER_DIR!) && !helperState().added);
const dir = prepareHelper();
is("its folder is made, with the address and a key", /"key":"[0-9a-f]{64}"/.test(fs.readFileSync(path.join(dir, "config.json"), "utf-8")));

{ // Who may speak on this line
  const knock = (origin: string | undefined, say: object[]) => new Promise<string>((done) => {
    const w = new WebSocket(`ws://127.0.0.1:${port}/browser-helper`, origin ? { origin } : {}); let heard = 0;
    w.on("open", () => w.send(JSON.stringify(say[0]))); w.on("message", () => { heard++; if (say[heard]) w.send(JSON.stringify(say[heard])); }); w.on("close", () => done(`closed ${heard}`)); w.on("error", () => done("refused")); setTimeout(() => (w.terminate(), done("open")), 6500).unref();
  });
  const ext = `chrome-extension://${"a".repeat(32)}`;
  is("a page of the web is refused, and who does not know the key", (await knock("https://example.com", [{ hello: "x" }])) === "refused" && (await knock(undefined, [{ hello: "x" }])) === "refused" && (await knock(ext, [{ hello: "x" }, { proof: "0".repeat(64) }])) === "closed 1" && !helperState().connected.length);
}
const { chromium } = createRequire(import.meta.url)("playwright") as any;
const ctx = await chromium.launchPersistentContext(path.join(box, "profile"), { headless: false, viewport: null, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`, "--window-size=1000,700", "--no-sandbox"] });
try {
  is("the browser connects by itself", await until(() => helperState().connected.length), helperState());
  const p = ctx.pages()[0] ?? (await ctx.newPage());
  let hands: any[] = [], now = p;
  setPc(async (a) => Promise.all(a.steps.map(async (s: any) => {
    if (s.do === "windows") return { do: s.do, ok: true, own: [], windows: [{ id: "1", title: `${await now.title()} - Google Chrome`, program: "chrome", front: true }] };
    hands.push(s);
    return { do: s.do, ok: true, title: "by Windows", elements: [{ id: "u1", role: "Button", name: "Does nothing", value: "", depth: 1, off: false, enabled: true, password: false }] };
  })) as any);
  const use = (...steps: object[]) => askIn.run(async () => ({ ok: true }) as any, () => control_windows({ window: "Chrome", steps })).then((r) => r.text);
  const ref = (t: string, name: string) => new RegExp(`\\[(e\\d+)\\][^\\n]*"${name}`).exec(t)?.[1] ?? "none";
  const open = async (x: string) => { hands = []; await p.goto(`${at}/${x}`); await p.bringToFront(); };

  await open("shop");
  let t = await use({ do: "read" });
  is("a page is read: what is on the screen, and how long it is", /Lamp model 2"/.test(t) && !/Lamp model 15"/.test(t) && /screen 1 of \d/.test(t) && !hands.length, t);
  let from = Date.now();
  t = await use({ do: "read", find: "lamp model 187" });
  is(`far down an endless page: found, with its price and its button (${Date.now() - from} ms)`, /Lamp model 187"/.test(t) && /561 MAD/.test(t) && /Add to basket/.test(t) && !/Lamp model 186"/.test(t), t);
  is("  it is on the screen", await p.evaluate("(()=>{const r=[...document.querySelectorAll('h3')].find(x=>x.textContent=='Lamp model 187').getBoundingClientRect();return r.top>0&&r.bottom<innerHeight})()"));
  t = await use({ do: "click", ref: ref(t, "Add to basket") });
  is("  its own button is clicked", (await p.title()) === "Added 187" && /In the basket/.test(t), [await p.title(), t]);
  from = Date.now(); t = await use({ do: "read", find: "a red bicycle" });
  is(`what is not there: said, after the whole page (${Date.now() - from} ms)`, /in the whole page/.test(t) && /its end/.test(t), t);
  t = await use({ do: "scroll", to: "top" }); is("to the top", (await p.evaluate("scrollY")) === 0, t);
  t = await use({ do: "scroll", lines: 5 }); is("down", (await p.evaluate("scrollY")) > 300 && /screen \d/.test(t), t);
  t = await use({ do: "scroll", to: "bottom" }); is("to the end", await p.evaluate("scrollY+innerHeight>document.body.scrollHeight-20"), t);

  await open("chat");
  t = await use({ do: "read", find: "elodie احمد" });
  is("a list that scrolls by itself and forgets what is not seen; accents and أ do not matter", /Élodie أحمد"/.test(t), t);
  t = await use({ do: "click", ref: ref(t, "Élodie") });
  is("  a box without a role is clicked", (await p.title()) === "Open Élodie أحمد", [await p.title(), t]);

  await open("watch");
  const asks: any[] = [], tell = (...steps: object[]) => askIn.run(async (q: any) => (asks.push(q), { ok: true }) as any, () => control_windows({ window: "Chrome", steps })).then((r) => r.text);
  t = await tell({ do: "read", find: "comment" });
  is("comments that come late, far below: found, with their field", /Add a comment/.test(t), t);
  if (!/Edit "Add a comment/.test(t)) t = await tell({ do: "read", find: "Add a comment" });
  t = await tell({ do: "click", ref: ref(t, "Add a comment") });
  if (!/Edit "Add a comment/.test(t)) t = await tell({ do: "read", find: "Add a comment" });
  t = await tell({ do: "type", ref: ref(t, "Add a comment"), text: "❤️" });
  if (!/Button "Comment"/.test(t)) t = await tell({ do: "read", find: "comment" });
  const quiet = asks.every((q) => !q.danger); asks.length = 0;
  t = await tell({ do: "click", ref: ref(t, "Comment\"") });
  is("  written, and put on the page after a question that shows the words", (await p.title()) === "Posted ❤️" && quiet && asks.filter((q) => q.danger).length === 1 && /❤️/.test(JSON.stringify(asks)), [await p.title(), quiet, asks, t]);

  await open("form");
  t = await use({ do: "read" });
  is("fields with their names, choices, the frame, the shadow", /Edit "Full name"/.test(t) && /choices: Rabat \| Fès \| Oujda/.test(t) && /Inside the frame/.test(t) && /In the shadow/.test(t) && /CheckBox[^\n]*agree[^\n]*not ticked/.test(t), t);
  is("  a password and a card are never read", !/hunter2|4111/.test(t) && (t.match(/the user types it/g) ?? []).length === 2, t);
  const all = t;
  t = await use({ do: "click", ref: ref(all, "Send it") });
  is("what lies over it is told", /lies over it: "We use cookies Accept/.test(t), t);
  await use({ do: "click", ref: ref(all, "Accept") });
  t = await use({ do: "type", ref: ref(all, "Full name"), text: "Sara Example" }, { do: "type", ref: ref(all, "City"), text: "fes" }, { do: "click", ref: ref(all, "I agree") }, { do: "type", ref: ref(all, "Day"), text: "2027-03-04" }, { do: "type", ref: ref(all, "Write a message"), text: "Hello\nthere" });
  is("written, chosen, ticked", JSON.stringify(await p.evaluate("[nm.value,document.querySelector('select').value,document.querySelector('[type=checkbox]').checked,document.querySelector('[type=date]').value]")) === '["Sara Example","Fès",true,"2027-03-04"]' && /Hello[\s\S]*there/.test(await p.evaluate("document.querySelector('[contenteditable]').innerText")) && !/old/.test(await p.evaluate("document.querySelector('[contenteditable]').innerText")), t);
  t = await use({ do: "type", ref: ref(all, "City"), text: "Paris" }); is("  a choice that is not there is told", /not one of its choices: Rabat/.test(t), t);
  t = await use({ do: "click", ref: ref(all, "Inside the frame") }); is("in a frame", /Frame pressed/.test(t), t);
  t = await use({ do: "type", ref: ref(all, "Full name"), text: "Sara B", enter: true }); is("Enter sends the form", (await p.title()) === "Sent Sara B", [await p.title(), t]);
  t = await use({ do: "click", ref: ref(all, "In the shadow") }); is("in the shadow", (await p.title()) === "Shadow", t);
  t = await use({ do: "click", ref: ref(all, "Not yet") }); is("a button that is off is told", /it is off/.test(t), t);
  hands = []; t = await use({ do: "click", ref: ref(all, "Does nothing") }); is("a click that changes nothing is told", /did not change after the click/.test(t) && !hands.length, t);
  t = await use({ do: "click", ref: ref(all, "Does nothing"), mouse: true }); is("  then the mouse of Windows does it", hands.some((h) => h.do === "click" && h.id === "u1"), [hands, t]);
  hands = []; t = await use({ do: "keys", keys: ["tab"] }); is("keys go by Windows, the page is read after", hands.length === 1 && hands[0].do === "keys" && /Full name/.test(t + all), [hands, t]);
  t = await use({ do: "read" }); await use({ do: "read", find: "full name" }); const tabs = ctx.pages().length;
  t = await use({ do: "click", ref: ref(t, "Open the shop") });
  is("a link for a new tab, by its number from before a search: the new tab is read", (await until(() => ctx.pages().length === tabs + 1)) && /Lamp model 1"/.test(t) && /Tab: Shadow/.test(t), t);
  now = ctx.pages().at(-1);
  t = await use({ do: "read" }, { do: "wait", seconds: 0.2 }); t = await use({ do: "click", ref: ref(t, "Tab: Shadow") }); now = p;
  is("back to the other tab", /Full name/.test(t), t);
  // More in one go: by names, a whole form, pages, tabs, what plays
  await open("booking"); asks.length = 0;
  t = await tell({ do: "fill", fields: [{ name: "First name", text: "Sara" }, { name: "Phone", text: "0600" }, { name: "Country", text: "morocco" }, { name: "Window seat", text: "true" }, { name: "Return trip", text: "true" }, { name: "Nickname", text: "x" }, { name: "Secret", text: "x" }] });
  is("a whole form in one step, without reading first", (await p.evaluate("[a.value,b.value,co.textContent,ok.checked,two.checked,pw.value].join()")) === "Sara,0600,Morocco,true,true," && /5 field\(s\) written/.test(t) && /"Nickname": no field/.test(t) && /"Secret": a secret field/.test(t) && asks.every((q) => !q.danger), [await p.evaluate("[a.value,b.value,co.textContent,ok.checked,two.checked].join()"), t]);
  t = await tell({ do: "fill", fields: { "Window seat": "no", Country: "Atlantis" } });
  is("  unticked; a choice that is not there is told", (await p.evaluate("ok.checked")) === false && /not one of its choices: Spain \| Morocco \| France/.test(t), t);
  await open("booking"); asks.length = 0;
  t = await tell({ do: "click", name: "More" }, { do: "click", name: "share link" });
  is("a menu opened and its button clicked in one call, by their names", (await p.title()) === "Shared" && asks.every((q) => !q.danger), [await p.title(), t]);
  t = await tell({ do: "click", name: "Twin" }); is("  two with this name: none is clicked", /2 things are named "Twin"/.test(t), t);
  t = await tell({ do: "click", name: "Shar" }); is("  a part of a name is not enough, what is like it is told", /named exactly "Shar"\. Like it: Button "Share link"/.test(t), t);
  t = await tell({ do: "click", name: "Delete" }); is("  a dangerous name is asked about", asks.filter((q) => q.danger).length === 1 && (await p.title()) === "Gone", [asks, t]);
  await open("form"); await p.goto(`${at}/booking`); asks.length = 0;
  t = await tell({ do: "back" }); is("back: the page before is read", /^[\s\S]*Full name/.test(t) && /\/form$/.test(p.url()), t);
  t = await tell({ do: "forward" }); is("  and on again", /First name/.test(t), t);
  t = await tell({ do: "forward" }); is("  nothing after it: said", /no page after this one/.test(t), t);
  await p.evaluate("a.value='typed'"); t = await tell({ do: "reload" }); is("loaded again", (await p.evaluate("a.value")) === "" && /First name/.test(t), t);
  const more = await ctx.newPage(); await more.goto(`${at}/film`); await more.mouse.click(50, 50); await p.bringToFront();
  t = await tell({ do: "media", action: "play" });
  is("what plays is found in no tab that is silent", /no video or sound/.test(t), t);
  t = await tell({ do: "tab", to: "film" }, { do: "media", action: "play" }, { do: "media", action: "seek", value: "+30" });
  is("to another tab by its name, played, 30 seconds on", (await more.evaluate("!x.paused&&x.currentTime>=29&&x.currentTime<40")) && /The player: playing at 0:3\d of 2:00/.test(t), [t, await more.evaluate("[x.paused,x.currentTime].join()")]);
  now = more;
  t = await tell({ do: "media", action: "seek", value: "1:10" }, { do: "media", action: "speed", value: "1.5" }, { do: "media", action: "volume", value: "40" }, { do: "media", action: "pause" });
  is("  to a time, faster, softer, stopped", (await more.evaluate("x.paused&&x.currentTime>=69&&x.currentTime<75&&x.playbackRate===1.5&&Math.round(x.volume*100)===40")) && /paused at 1:1\d of 2:00, speed 1\.5, volume 40%/.test(t), t);
  t = await tell({ do: "tab", to: "nowhere land" }); is("  a tab that is not open: said, with those that are", /no open tab "nowhere land"\. Open: [^\n]*"Booking"/.test(t), t);
  asks.length = 0; now = more;
  t = await askIn.run(async (q: any) => (asks.push(q), { ok: !q.danger }) as any, () => control_windows({ window: "Chrome", steps: [{ do: "close_tab" }] })).then((r) => r.text);
  is("closing a tab is asked; no: it stays", asks.filter((q) => q.danger).length === 1 && asks.some((q) => q.detail === 'close the tab "Film"') && !more.isClosed(), [asks, t]);
  t = await tell({ do: "close_tab" }); is("  yes: closed", await until(() => more.isClosed(), 3000), t);
  now = p; await p.bringToFront(); await open("form");
  // Its page is replaced while it is used
  t = await use({ do: "read" }); await p.goto(`${at}/shop`); t = await use({ do: "click", ref: ref(t, "Send it") });
  is("another page meanwhile: said, nothing is clicked", /not in the page any more|other page/.test(t), t);
  await p.goto("chrome://version"); hands = []; t = await use({ do: "read" });
  is("a page no extension may read: by Windows, as before", hands.length > 0 && /by Windows/.test(t), t);
  const { browserFor, helperInstead } = await import("../server/ownBrowser.ts");
  is("a page opens in the browser that has the helper, unless another is named", browserFor(false) === "Chrome" && browserFor("Edge") === "Edge" && browserFor("usual") === null, browserFor(false));
  is("  also when the model wants to open another browser by itself", helperInstead("msedge", "open youtube") === "chrome" && helperInstead("browser", "open a page") === "chrome" && helperInstead("youtube.com", "open youtube") === "https://youtube.com" && helperInstead("msedge", "open edge") === null && helperInstead("notepad", "open notepad") === null);
  await ctx.close();
  await until(() => !helperState().connected.length);
  is("  and when that browser is closed: it is remembered", browserFor(false) === "Chrome");
  is("the browser is closed: known", await until(() => !helperState().connected.length));
} catch (e: any) { is("no error", false, e?.stack ?? String(e)); }
console.log(bad ? `${bad} BAD` : "all right");
await ctx.close().catch(() => {}); site.close();
try { fs.rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temporary folder */ }
process.exit(bad ? 1 : 0);
