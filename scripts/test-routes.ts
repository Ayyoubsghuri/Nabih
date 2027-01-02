/** npx tsx scripts/test-routes.ts: from the words in the small window to the right hand: slides, a folder and its undo, a setting, Outlook. Nabih whole, with stand-ins for the model and for Windows. */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createCanvas } from "@napi-rs/canvas";
const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih routes "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
// The tools of Windows are declared when it starts.
const TRUE = process.platform;
Object.defineProperty(process, "platform", { value: "win32" });
let bad = 0, tools: string[] = [], asked: string[] = [], turn = 0, json: any[] = [], calls: any[] = [];
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1800)}`); if (!ok) bad++; };
const model = http.createServer(async (q, r) => {
  let b = ""; for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (q.url !== "/api/chat") return void r.end("{}");
  const x = JSON.parse(b);
  if (x.format) { asked.push(x.messages.at(-1).content); return void r.end(JSON.stringify({ message: { content: JSON.stringify(json.shift() ?? {}) }, done: true }) + "\n"); }
  if (!turn++) tools = (x.tools ?? []).map((t: any) => t.function.name);
  const c = calls.shift();
  r.end(JSON.stringify({ message: c ? { content: "", tool_calls: [{ function: c }] } : { content: "It is done." }, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => model.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(model.address() as any).port}`;
const { startServer } = await import("../server/app.ts"), W = await import("../server/windows.ts"), F = await import("../server/foldersLive.ts"), P = await import("../server/slidesLive.ts"), S = await import("../server/settings.ts"), O = await import("../server/outlook.ts");
let front = { id: "7", title: "offer.pptx - PowerPoint", program: "POWERPNT", front: true };
const hands: any[] = [];
let inked = 0;
const white = (() => { const c = createCanvas(900, 700), x = c.getContext("2d"); x.fillStyle = "#222"; x.fillRect(0, 0, 900, 700); x.fillStyle = "#fff"; x.fillRect(100, 150, 700, 450); return c.toBuffer("image/png"); })();
W.setPc(async (a) => a.steps.map((s: any) => (s.do === "under" || s.do === "windows" ? { do: s.do, ok: true, own: [], windows: [front] } : { do: s.do, ok: true, title: front.title, elements: [], ...(s.do === "draw" ? (hands.push(["paint", s]), { count: inked }) : {}), ...(s.do === "grab" ? (fs.writeFileSync(s.file, white), { x: 0, y: 0 }) : {}), ...(s.do === "picture" ? (fs.writeFileSync(s.file, white), {}) : {}) })) as any);
P.setSlidesHand(async (a) => a.steps.map((s: any) => (hands.push(["slides", s]), s.do === "look" ? { do: "look", ok: true, doc: "offer.pptx", current: 1, slides: [{ n: 1, shapes: [{ ref: "1", kind: "title", text: "Our offer", size: 30, at: [5, 5, 90, 15] }] }] } : s.do === "copy" ? { do: "copy", ok: true, name: path.join(box, "before.pptx") } : { do: s.do, ok: true })));
const home = path.join(box, "home"), at = path.join(home, "Downloads"); fs.mkdirSync(at, { recursive: true }); for (const n of ["a.pdf", "b.pdf", "c.txt"]) fs.writeFileSync(path.join(at, n), n);
F.setFilesHand(async (a) => a.steps.map((s: any) => (hands.push(["files", s]), { do: s.do, ok: true, path: at, known: { home, downloads: at }, selected: [] })));
S.setSettingsHand(async (a) => a.steps.map((s: any) => (hands.push(["settings", s]), { do: s.do, ok: true, value: "on" })));
O.setOutlook(true); O.setOutlookHand(async (a) => a.steps.map((s: any) => (hands.push(["outlook", s]), { do: s.do, ok: true, total: 1, folder: "Inbox", list: [{ id: "L", from: "Sara", address: "s@example.com", to: "", subject: "Hello", at: "2026-05-01", unread: true, files: 0 }] })) as any);
const port = await startServer({ port: 0, production: true });
async function say(content: string, o: { json?: any[]; calls?: any[]; session?: string } = {}) {
  json = o.json ?? []; calls = o.calls ?? []; tools = []; asked = []; turn = 0; hands.length = 0;
  const res = await fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", signal: AbortSignal.timeout(40_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quick: true, session: o.session ?? "quick_r", settings: { model: "fake:1b", planFirst: false, reviewWork: false }, messages: [{ role: "user", content }] }) });
  let text = ""; for (const l of (await res.text()).split("\n\n")) if (l.startsWith("data: ")) { const e = JSON.parse(l.slice(6)); if (e.type === "text_delta") text += e.text; }
  return { text, tools, hands: hands.map(([w, s]) => `${w}:${s.do}`).join(), asked: asked.length };
}
const ls = () => fs.readdirSync(at).sort().join("|");
try {
  let r = await say("make this title bigger", { json: [{ here: true, steps: [{ do: "format", shape: "1", grow: 8 }], done: true, say: "The title is bigger." }] });
  is("slides in front: done in them, one question to the model", /^The title is bigger\.[\s\S]*before\.pptx/.test(r.text) && r.hands === "slides:look,slides:copy,slides:format,slides:look".replace(/,slides:look$/, "") && r.asked === 1 && !r.tools.length, r);
  front = { id: "8", title: "Downloads - File Explorer", program: "explorer", front: true };
  r = await say("put the pdfs in one folder", { json: [{ here: true, steps: [{ do: "move", files: ["*.pdf"], to: "PDFs" }], done: true, say: "The two PDFs are in PDFs." }] });
  is("a folder in front: done with its files", /^The two PDFs are in PDFs/.test(r.text) && ls() === "PDFs|c.txt", [r, ls()]);
  r = await say("undo"); is("  undo: back at once, without the model", /Put back as it was: 2/.test(r.text) && ls() === "a.pdf|b.pdf|c.txt" && !r.asked, [r, ls()]);
  front = { id: "9", title: "Some film - YouTube - Google Chrome", program: "chrome", front: true };
  r = await say("turn on bluetooth", { calls: [{ name: "windows_settings", arguments: { do: "bluetooth", value: "on" } }] });
  is("a setting over a film: its own tool, the film is not looked at", r.tools.includes("windows_settings") && r.hands === "settings:bluetooth" && /done/.test(r.text), r);
  r = await say("find the mail from Sara in outlook", { calls: [{ name: "outlook", arguments: { action: "find", from: "Sara" } }] });
  is("Outlook named: its own tool", r.tools.includes("outlook") && r.hands === "outlook:find", r);
  front = { id: "10", title: "Inbox - me - Outlook", program: "outlook", front: true };
  r = await say("reply to this message that I agree", { calls: [{ name: "outlook", arguments: { action: "find" } }] });
  is("Outlook in front: its own tool too", r.tools.includes("outlook") && r.hands.startsWith("outlook:find"), r);
  front = { id: "9", title: "Some film - YouTube - Google Chrome", program: "chrome", front: true };
  front = { id: "11", title: "Untitled - Paint", program: "mspaint", front: true };
  const draw = { name: "control_windows", arguments: { window: "Paint", steps: [{ do: "draw", strokes: [[[20, 80], [50, 20], [80, 80], [20, 80]]] }] } }, good = { asked: [{ part: "a house", seen: "a house", done: true }], next: "" };
  inked = 98; r = await say("draw a house", { calls: [null, draw], json: [good] });
  is("Paint: it says that it drew and did not: sent back, then it draws", r.hands === "paint:draw" && !/⚠️/.test(r.text) && /done/.test(r.text), r);
  inked = 0; r = await say("draw a house", { calls: [draw], json: [good, good, good] });
  is("  the sheet stays empty: never told as drawn", /still empty/.test(r.text) && !/It is done/.test(r.text), r);
  front = { id: "9", title: "Some film - YouTube - Google Chrome", program: "chrome", front: true };
  r = await say("what is this about"); is("other work: these tools are not in the list", !r.tools.includes("windows_settings") && !r.tools.includes("outlook"), r);
} catch (e: any) { is("no error", false, String(e?.stack ?? e)); }
Object.defineProperty(process, "platform", { value: TRUE });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
