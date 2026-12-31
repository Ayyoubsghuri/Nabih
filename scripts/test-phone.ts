/** npx tsx scripts/test-phone.ts: the door of the phone. Who gets in, what it can see and take, a work of the window followed from start to end. */
import crypto from "node:crypto";
import dgram from "node:dgram";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih phone "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
process.env.NABIH_PHONE_PORT = "38322";
process.env.NABIH_STATE_DIR = path.join(box, ".nabih");
process.env.NABIH_TOOLS_DIR = path.join(box, "my-tools");
process.env.NABIH_PHONE_ADDRESS = "127.0.0.1";
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : typeof saw === "string" ? saw : JSON.stringify(saw)}`); if (!ok) bad++; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// A stand-in for the models: writes a file through a tool, then answers.
let tools: string[] = [], asksIt = false, asksMore = false, lastSaid = "";
const ollama = http.createServer(async (q, r) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (q.url !== "/api/chat") return void r.end("{}");
  const j = JSON.parse(b);
  if (j.format) return void r.end(JSON.stringify({ message: { content: "{}" }, done: true }) + "\n");
  if (j.tools) tools = [...new Set([...tools, ...j.tools.map((t: any) => t.function.name)])];
  const last = j.messages[j.messages.length - 1];
  const call = asksIt ? { name: "my_hello", arguments: {} } : null;
  asksIt = false;
  lastSaid = String(last?.content ?? "");
  if (asksMore) return void r.end(JSON.stringify({ message: { content: "Saved. Would you like me to add prices?" }, done: true }) + "\n");
  r.write(JSON.stringify({ message: call && last ? { content: "", tool_calls: [{ function: call }] } : { content: "C'est fait : liste.txt est prêt. " } }) + "\n");
  r.end(JSON.stringify({ message: {}, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => ollama.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(ollama.address() as any).port}`;
const { startServer } = await import("../server/app.ts");
const { isPrivate } = await import("../server/phone/phone.ts");
const port = await startServer({ port: 0, production: true });
const pc = async (body?: object, headers = {}) => { const r = await fetch(`http://127.0.0.1:${port}/api/phone`, body ? { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) } : undefined); return { status: r.status, ...((await r.json().catch(() => ({}))) as any) }; };

let token = "", print = "";
interface Got { status: number; body: any; raw: Buffer }
const ask = (method: string, where: string, o: { body?: object | Buffer; token?: string; headers?: Record<string, string>; host?: string } = {}) => new Promise<Got>((ok, no) => {
  const data = o.body instanceof Buffer ? o.body : o.body ? Buffer.from(JSON.stringify(o.body)) : undefined;
  const q = https.request({ host: o.host ?? "127.0.0.1", port: 38322, path: where, method, rejectUnauthorized: false, agent: false, headers: { "x-nabih": "1", authorization: `Bearer ${o.token ?? token}`, ...(data ? { "content-type": o.body instanceof Buffer ? "application/octet-stream" : "application/json", "content-length": data.length } : {}), ...o.headers } }, (r) => {
    const cert = (r.socket as tls.TLSSocket).getPeerCertificate(true)?.raw;
    if (cert) print = crypto.createHash("sha256").update(cert).digest("base64url");
    const parts: Buffer[] = [];
    r.on("data", (c) => parts.push(c)).on("end", () => { const raw = Buffer.concat(parts); let body: any = null; try { body = JSON.parse(raw.toString()); } catch { /* a file */ } ok({ status: r.statusCode!, body, raw }); }).on("error", no);
  });
  q.on("error", no);
  q.end(data);
});

try {
  is("off at first: nothing listens", await ask("GET", "/hello").then(() => false, () => true));
  is("no keys are made before it is used", !fs.existsSync(process.env.NABIH_PHONE_FILE!) || !(await pc()).on);
  const evil = await new Promise<number>((ok) => http.get({ host: "127.0.0.1", port, path: "/api/phone", headers: { host: "evil.example.com" } }, (r) => ok(r.statusCode!)));
  is("a web site that points at this computer is refused", evil === 403, evil);
  await pc({ action: "on" });
  is("on", (await pc()).on);
  if (process.platform !== "win32") is("the keys are readable by the user only", (fs.statSync(process.env.NABIH_PHONE_FILE!).mode & 0o77) === 0);
  is("no token: refused", (await ask("GET", "/hello", { token: "x".repeat(43) })).status === 401);
  is("from a web page: refused", (await ask("GET", "/hello", { headers: { origin: "https://evil.example.com" } })).status === 403);
  is("no join without a code on the screen", (await ask("POST", "/join", { body: { code: "abc", name: "x" } })).status === 403);
  is("old TLS refused", await new Promise((ok) => { const s = tls.connect({ host: "127.0.0.1", port: 38322, rejectUnauthorized: false, maxVersion: "TLSv1.2" }, () => (s.destroy(), ok(false))); s.on("error", () => ok(true)); }));

  let st = await pc({ action: "join" });
  const code = new URL(st.join.code), c = code.searchParams;
  is("the code carries the fingerprint of the certificate", c.get("f") === print, { print, code: st.join.code });
  is("a wrong code: refused", (await ask("POST", "/join", { body: { code: "wrong", name: "Thief" } })).status === 403);
  const first = await ask("POST", "/join", { body: { code: c.get("c"), name: "Mon téléphone\u202e\n<b>" } });
  is("the right code: a number to compare", /^\d{4}$/.test(first.body.number), first.body);
  is("the same code twice: refused", (await ask("POST", "/join", { body: { code: c.get("c"), name: "Copy" } })).status === 403);
  st = await pc();
  is("the window shows its name and the same number, no code any more", st.join.ask.number === first.body.number && !/[\u202e\n]/.test(st.join.ask.name) && !st.join.code, st.join);
  const late = ask("GET", `/joined?id=${first.body.wait}`);
  await wait(300);
  is("not in before the yes", !(await pc()).phones.length);
  await pc({ action: "allow" });
  const inn = await late;
  token = inn.body.token;
  is("allowed: a token", token?.length === 43, inn.body);
  is("the computer keeps only the hash of the token", !fs.readFileSync(process.env.NABIH_PHONE_FILE!, "utf-8").includes(token));
  is("connected", (await ask("GET", "/hello")).body.pc === os.hostname());

  st = await pc({ action: "join" });
  const again = await ask("POST", "/join", { body: { code: new URL(st.join.code).searchParams.get("c"), name: "B" } });
  const no = ask("GET", `/joined?id=${again.body.wait}`);
  await wait(200);
  await pc({ action: "deny" });
  is("denied: no token", (await no).status === 403 && (await pc()).phones.length === 1);

  // Files
  const old = await Promise.all([["POST", "/upload?name=a.txt"], ["POST", "/chat"], ["POST", "/stop"], ["POST", "/delete"], ["GET", "/models"]].map(([m, w]) => ask(m, w, m === "POST" ? { body: { text: "x", id: "c1" } } : {})));
  is("the phone gives no work and sends no file", old.every((r) => r.status === 404) && !fs.existsSync(path.join(box, "uploads", "a.txt")), old.map((r) => r.status));
  fs.writeFileSync(path.join(box, "private.txt"), "no");
  fs.mkdirSync(path.join(box, ".nabih"), { recursive: true });
  fs.writeFileSync(path.join(box, ".nabih", "k.json"), "no");
  if (process.platform !== "win32") fs.symlinkSync("/etc/hostname", path.join(box, "resultats", "link.txt"));
  for (const p of ["private.txt", "../../../../etc/passwd", "/etc/passwd", ".nabih/k.json", "resultats/../private.txt", "phone.json", "resultats/link.txt", "resultats", "uploads/\0"]) is(`not given: ${JSON.stringify(p)}`, (await ask("GET", `/file?path=${encodeURIComponent(p)}`)).status === 404);
  is("nothing of the window is behind this door", (await Promise.all(["/api/phone", "/api/chat", "/api/keys", "/files/private.txt", "/constructor", "/"].map((p) => ask("GET", p)))).every((r) => r.status === 404));

  // A request
  await fetch(`http://127.0.0.1:${port}/api/phone/prefs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "fake:1b", planFirst: false, reviewWork: false }) });
  // The window: it gives its conversations when a phone is there, and hears of the answers.
  const local = (where: string, body: object, signal?: AbortSignal) => fetch(`http://127.0.0.1:${port}${where}`, { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const heardThere: any[] = [], news = await fetch(`http://127.0.0.1:${port}/api/phone/news`);
  void (async () => { const dec = new TextDecoder(); for await (const c of news.body as any) for (const l of dec.decode(c).split("\n")) if (l.startsWith("data: ")) heardThere.push(JSON.parse(l.slice(6))); })().catch(() => {});
  await wait(200);
  is("the window is told that a phone is there", heardThere[0]?.type === "phone_ready", heardThere);
  const say = (m: object[]) => ({ ids: ["c1", "c2"], chats: [{ id: "c1", title: "La liste", at: 5, messages: m }] });
  await local("/api/phone/chats", { ids: ["c2", "c3"], chats: [{ id: "c2", title: "Old", at: 1, messages: [] }, { id: "c3", title: "Gone", at: 2, messages: [] }, { id: "c9", title: "not listed", messages: [] }] });
  is("the window's conversations are shown", (await local("/api/phone/chats", say([{ role: "user", text: "écris liste.txt" }, { role: "assistant", text: "", state: "working", doing: "Write file", files: ["private.txt"], since: Date.now() - 65_000, steps: [{ text: "Search", about: "prix", state: "done" }, { text: "Write file", state: "doing", at: "3/19" }], plan: [{ text: "Find", state: "completed" }, { text: "Write", state: "in_progress" }] }]))).ok);
  let l = (await ask("GET", "/chats")).body;
  is("the last one first, what it does, those deleted are gone", JSON.stringify(l.chats.map((c: any) => [c.id, c.working, c.doing])) === '[["c1",true,"Write file"],["c2",false,""]]', l);
  is("where the work is: its steps, its plan, its time", l.chats[0].count === 2 && l.chats[0].steps[1].at === "3/19" && l.chats[0].plan.map((x: any) => x.state).join() === "done,doing" && l.chats[0].seconds >= 65 && l.chats[0].seconds < 80 && !l.chats[1].steps, l.chats[0]);
  is("a private file is not offered", (await ask("GET", "/chat?id=c1")).body.messages[1].files.length === 0);
  const now = (await ask("GET", "/hello")).body.now, news1 = ask("GET", `/wait?after=${now}`), later = ask("GET", `/chats?rev=${l.rev}`);
  // The work of the window, with a question in it: the yes comes from the phone.
  const { writeFile } = fs.promises, kept = path.join(process.env.NABIH_STATE_DIR!, "my-tools.json"), stop = new AbortController();
  fs.mkdirSync(process.env.NABIH_TOOLS_DIR!, { recursive: true });
  await writeFile(path.join(process.env.NABIH_TOOLS_DIR!, "hello.py"), '"""Says hello."""\ndef hello():\n    """Says hello."""\n    return "hello"\n');
  asksIt = true;
  const run = local("/api/chat", { settings: { model: "fake:1b", planFirst: false, reviewWork: false }, session: "c1", messages: [{ role: "user", content: "use hello" }] }, stop.signal).then((r) => r.text()).catch(() => "");
  const q = (await news1).body.notes[0];
  is("a question comes to the phone, with its conversation", q?.kind === "ask" && q.chat === "c1", q);
  is("the open list hears of it at once", (await later).body.asks.length === 1);
  const a = (await ask("GET", "/chat?id=c1")).body.ask;
  is("what is asked", /May I use your tool/.test(a?.title) && a.danger && !fs.existsSync(kept), a);
  is("yes from the phone", (await ask("POST", "/answer", { body: { id: a.id, ok: true } })).status === 200);
  for (let i = 0; i < 40 && !fs.existsSync(kept); i++) await wait(100);
  is("the work went on with this yes", /hello/.test(fs.existsSync(kept) ? fs.readFileSync(kept, "utf-8") : ""));
  stop.abort();
  await run;
  is("the window closes its question", heardThere.some((e) => e.type === "phone_answer" && e.id === a.id), heardThere);
  is("an answer counts once", (await ask("POST", "/answer", { body: { id: a.id, ok: true } })).status === 409 && !(await ask("GET", "/chats")).body.asks.length);
  // An answer that ends with a question: its yes from the phone, the window goes on.
  asksMore = true;
  const talk = (messages: object[], session = "c1") => local("/api/chat", { settings: { model: "fake:1b", planFirst: false, reviewWork: false }, session, messages }).then((r) => r.text());
  const answered = await talk([{ role: "user", content: "write a poem about milk" }]), more = (await ask("GET", "/chat?id=c1")).body.ask;
  is("the question of an answer comes with Yes and No", /"type":"follow"[^}]*"yes":"Yes","no":"No"/.test(answered) && more?.title === "Would you like me to add prices?" && !more.danger, [answered.slice(-400), more]);
  is("its yes goes to the window", (await ask("POST", "/answer", { body: { id: more?.id, ok: true } })).status === 200 && (await wait(100), heardThere.some((e) => e.type === "phone_follow" && e.id === more?.id && e.ok === true)) && !(await ask("GET", "/chats")).body.asks.length, heardThere);
  asksMore = false;
  const goes = await talk([{ role: "user", content: "write a poem about milk" }, { role: "assistant", content: "Saved. Would you like me to add prices?" }, { role: "user", content: "Yes" }]);
  is("the model hears what the yes is for", lastSaid.includes("Would you like me to add prices?") && !goes.includes('"follow"'), lastSaid.slice(0, 300));
  asksMore = true;
  await talk([{ role: "user", content: "write a poem about milk" }]);
  await talk([{ role: "user", content: "write a poem about tea" }], "c2");
  is("only the last one waits", (await ask("GET", "/chats")).body.asks.map((x: any) => x.chat).join() === "c2");
  asksMore = false;
  await talk([{ role: "user", content: "write a poem about tea" }, { role: "assistant", content: "Would you like more?" }, { role: "user", content: "no thanks" }], "c2");
  is("gone when the conversation goes on", !(await ask("GET", "/chats")).body.asks.length);
  // Ready
  const { phoneNews } = await import("../server/phone/phone.ts");
  await writeFile(path.join(box, "resultats", "liste.txt"), "lait\npain");
  phoneNews.done({ chat: "c1", ask: "écris liste.txt", ok: true, files: ["resultats/liste.txt"], seconds: 40 });
  const note = (await ask("GET", `/wait?after=${q.n}`)).body.notes.find((x: any) => x.kind === "done");
  // The quick window: the tools and the model of the window, without saying which.
  const seen = tools;
  tools = [];
  const fast = await fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ quick: true, session: "quick_1", messages: [{ role: "user", content: "play weeknd starboy" }] }) }).then((r) => r.text());
  is("the quick window can play a song: it has the tools and the model of the window", tools.includes("youtube") && fast.includes('"model":"fake:1b"') && !fast.includes('"type":"error"'), { tools, fast: fast.slice(0, 400) });
  const plan = (body: object) => fetch(`http://127.0.0.1:${port}/api/quick`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.text());
  is("a selected text: changed at once, or given to the tools", !(await plan({ ask: "make it shorter", text: "Bonjour" })).includes('"tools"') && (await plan({ ask: "make a word file from it", text: "Bonjour" })).includes('"tools":true'));
  // "Transcribe this": the words of a picture, or a sound.
  const given = async (content: string, name: string, kind: string, mimeType: string, data: string) => {
    tools = [];
    const r = await fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { model: "fake:1b", planFirst: false, reviewWork: false }, session: "pic", messages: [{ role: "user", content, attachments: [{ id: "a1", name, kind, mimeType, data }] }] }) }).then((x) => x.text());
    return { tools, r };
  };
  const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  for (const words of ["transcribe this", "فرغ ليا هاد الصورة"]) {
    const p = await given(words, "scan.txt", "document", "text/plain", Buffer.from("Bonjour").toString("base64")), q = await given(words, "photo.png", "image", "image/png", dot);
    is(`"${words}" with a picture or a document: no audio tool`, p.tools.length > 0 && q.tools.length > 0 && ![...p.tools, ...q.tools].includes("transcribe_audio") && !/Transcribe audio/i.test(p.r + q.r), { p: p.tools, q: q.tools, r: q.r.slice(0, 600) });
  }
  const mirror = (await ask("GET", "/chat?id=quick_1")).body;
  is("the phone sees the conversation of the small window, finished", mirror.title === "play weeknd starboy" && !mirror.working && mirror.messages[0].text === "play weeknd starboy" && mirror.messages[1].state === "done", mirror);
  const { phoneSmall } = await import("../server/phone/phone.ts"), sm = phoneSmall("quick_2", [{ role: "user", content: "make the list" }]);
  sm.event({ type: "tool_call", toolCall: { id: "t1", name: "write_file", displayName: "Write file", arguments: { path: "resultats/liste.txt" } } });
  sm.event({ type: "tool_status", id: "t1", text: "1/3" });
  const at = (await ask("GET", "/chats")).body.chats.find((x: any) => x.id === "quick_2");
  is("and what the small window is doing now", at?.working && at.doing === "1/3" && at.steps[0].text === "Write file" && at.steps[0].about === "liste.txt", at);
  await local("/api/phone/chats", { ids: [], chats: [] });
  is("the big window does not take it away", (await ask("GET", "/chats")).body.chats.some((x: any) => x.id === "quick_2" && x.working));
  sm.end(false);
  is("stopped: it does not run for ever", !(await ask("GET", "/chat?id=quick_2")).body.working);
  // Notifications: not on a phone with the app open, not when the user saw it on the computer.
  const quiet = async (f: () => void) => { const n0 = (await ask("GET", "/hello")).body.now; f(); return (await ask("GET", `/wait?s=4&after=${n0}`)).body.notes; };
  const ready = () => phoneNews.done({ chat: "quick_2", ask: "make the list", ok: true, files: [], seconds: 40 });
  let open = true;
  const app = (async () => { while (open) { await ask("GET", `/chat?id=quick_2&rev=${(await ask("GET", "/chat?id=quick_2")).body.rev}`); await wait(300); } })();
  await wait(200);
  is("the app is open: no notification", (await quiet(ready)).length === 0);
  open = false;
  phoneSmall("quick_2", [{ role: "user", content: "x" }]).end(true);
  await app;
  is("the app is closed: a notification", (await quiet(ready)).length === 1);
  let here = true;
  (globalThis as any).nabihDesk = { news: () => true, here: () => here, awake: () => {} };
  is("the user is at the computer and saw it there: none on the phone", (await quiet(ready)).length === 0);
  here = false;
  is("the user is away from the computer: on the phone", (await quiet(ready)).length === 1);
  delete (globalThis as any).nabihDesk;
  const named = await given("transcribe the recording réunion.mp3", "photo.png", "image", "image/png", dot);
  is("a recording that is named is still listened to", named.tools.includes("transcribe_audio"), named.tools);
  tools = seen;
  is("the phone is told when it is ready", note?.kind === "done" && /liste\.txt/.test(note.title) && note.file === "resultats/liste.txt", note);
  is("and gets the file", (await ask("GET", `/file?path=${encodeURIComponent(note.file)}`)).raw.toString() === "lait\npain");
  // Looked at inside the app
  const look = async (o: Record<string, string>) => (await ask("GET", `/look?${new URLSearchParams(o)}`));
  is("a text is shown in the app", (await look({ path: note.file })).body.text === "lait\npain");
  const XLSX: any = await import("xlsx"), X = XLSX.default ?? XLSX, wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["Nom", "Prix"], ...Array.from({ length: 250 }, (_, i) => [`p${i + 1}`, i + 0.5])]), "Un");
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["المدينة"], ["الرباط"]]), "Deux");
  fs.writeFileSync(path.join(box, "resultats", "prix.xlsx"), X.write(wb, { type: "buffer", bookType: "xlsx" }));
  const t1 = (await look({ path: "resultats/prix.xlsx" })).body, t2 = (await look({ path: "resultats/prix.xlsx", sheet: "Un", from: "200" })).body, t3 = (await look({ path: "resultats/prix.xlsx", sheet: "Deux" })).body;
  is("an Excel file: its sheets, 200 rows, then the others", t1.sheets.join() === "Un,Deux" && t1.total === 250 && t1.rows.length === 200 && t2.rows.length === 50 && t2.rows[49][0] === "p250" && t3.rows[0][0] === "الرباط", t1.sheets);
  // The smallest PDF with one line of text.
  fs.writeFileSync(path.join(box, "resultats", "a.pdf"), "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Contents 4 0 R/Resources<</Font<</F<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>>>endobj\n4 0 obj<</Length 38>>stream\nBT /F 24 Tf 40 100 Td (Bonjour) Tj ET \nendstream endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
  is("a PDF: its pages as pictures", (await look({ path: "resultats/a.pdf" })).body.pages === 1 && /^data:image\/jpeg;base64,.{1000}/.test((await look({ path: "resultats/a.pdf", page: "1" })).body.image));
  for (const p of ["private.txt", "../../../../etc/passwd", ".nabih/k.json", "phone.json", "resultats/link.txt"]) is(`not shown: ${p}`, (await look({ path: p })).status === 404);
  const bad = await look({ path: note.file, picture: "../../private.txt" });
  is("a picture of a Word file is asked by its name only, and an error tells no folder", bad.status === 400 && !bad.body.error.includes(box), bad.body);
  is("the list of files", (await ask("GET", "/files")).body.files.some((f: any) => f.name === "liste.txt"));
  const before = (await ask("GET", "/hello")).body.now;
  await pc({ action: "send", path: "resultats/liste.txt" });
  is("a file sent from the computer", (await ask("GET", `/wait?after=${before}`)).body.notes[0]?.kind === "file");
  is("only finished files are sent", (await pc({ action: "send", path: "private.txt" })).status === 400);

  // Found again
  const f = crypto.createHash("sha256"), nonce = "n".repeat(22), udp = dgram.createSocket("udp4"), sha = (s: string) => crypto.createHash("sha256").update(s).digest("base64url");
  void f;
  const heard = new Promise<string>((ok) => { udp.on("message", (m) => ok(m.toString())); setTimeout(() => ok(""), 1500); });
  udp.send(`Nabih? ${nonce} ${sha("someone else")}`, 38322, "127.0.0.1");
  udp.send(`Nabih? ${nonce} ${sha(`${print} ${nonce}`)}`, 38322, "127.0.0.1");
  is("found again on the network, by its own phone only", (await heard) === `Nabih! ${sha(`${nonce} ${print}`)} 38322`, await heard);
  udp.close();
  is("private networks only", ["192.168.1.4", "10.0.0.2", "::ffff:172.20.1.1", "100.80.1.2", "fd12::1"].every(isPrivate) && !["8.8.8.8", "172.32.0.1", "100.128.0.1", "2001:db8::1", "192.169.1.1", ""].some(isPrivate));

  await pc({ action: "forget", id: (await pc()).phones[0].id });
  is("taken away: refused at once", (await ask("GET", "/hello")).status === 401);
  for (let i = 0; i < 20; i++) await ask("GET", "/hello", { token: secret() });
  is("too many wrong tries: shut", (await ask("GET", "/hello")).status === 429);
  await pc({ action: "off" });
  is("off: nothing listens", await ask("GET", "/hello").then(() => false, () => true));
} catch (e: any) {
  is("no error", false, e?.stack ?? String(e));
}
function secret() { return crypto.randomBytes(32).toString("base64url"); }
fs.rmSync(box, { recursive: true, force: true });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
