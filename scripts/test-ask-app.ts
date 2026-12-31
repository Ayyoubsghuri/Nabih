/** On Windows, Nabih whole with a stand-in for the model: seeing the windows and using a program go on without a question, closing it asks. npx tsx scripts/test-ask-app.ts */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
if (process.platform !== "win32") { console.log("only on Windows"); process.exit(0); }
const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih ask "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
process.env.NABIH_STATE_DIR = path.join(box, ".nabih");
let bad = 0, todo: object[][] = [];
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw).slice(0, 1500)}`); if (!ok) bad++; };
const model = http.createServer(async (q, r) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (q.url !== "/api/chat") return void r.end("{}");
  if (JSON.parse(b).format) return void r.end(JSON.stringify({ message: { content: "{}" }, done: true }) + "\n");
  const steps = todo.shift();
  r.end(JSON.stringify({ message: steps ? { content: "", tool_calls: [{ function: { name: "control_windows", arguments: steps[0] } }] } : { content: "Done. Would you like me to go on?" }, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => model.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(model.address() as any).port}`;
const { startServer } = await import("../server/app.ts");
const port = await startServer({ port: 0, production: true });
const post = (where: string, body: object) => fetch(`http://127.0.0.1:${port}${where}`, { method: "POST", signal: AbortSignal.timeout(90_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
/** What it asked, and what the tools gave; every question gets a no. */
async function work(content: string, calls: object[][]) {
  todo = calls;
  const asked: string[] = [], gave: string[] = [], res = await post("/api/chat", { quick: true, session: "quick_t", settings: { model: "fake:1b", planFirst: false, reviewWork: false }, messages: [{ role: "user", content }] });
  let buf = "", follow = false;
  const dec = new TextDecoder();
  for await (const c of res.body as any) {
    const l = (buf += dec.decode(c, { stream: true })).split("\n\n");
    buf = l.pop()!;
    for (const x of l) if (x.startsWith("data: ")) {
      const e = JSON.parse(x.slice(6));
      if (e.type === "confirm") asked.push(e.title), void post("/api/confirm", { id: e.id, ok: false });
      else if (e.type === "tool_result") gave.push(String(e.toolCall?.result?.output ?? e.toolCall?.error));
      else if (e.type === "follow") follow = true;
    }
  }
  return { asked, gave, follow };
}
try {
  const see = await work("which windows are open", [[{ steps: [{ do: "windows" }] }]]);
  is("seeing the windows: no question", !see.asked.length && see.gave.length && !/^ERROR|refused/i.test(see.gave[0]), see);
  is("Yes and No under the answer", see.follow, see);
  const open = await work("open notepad and press enter in it", [[{ steps: [{ do: "open", what: "notepad" }] }], [{ window: "Notepad", steps: [{ do: "keys", keys: ["ctrl+a", "enter"] }] }]]);
  is("opening a program and using it: no question", !open.asked.length && open.gave.length >= 2 && open.gave.every((g) => !/^ERROR|refused/i.test(g)), open);
  const close = await work("open notepad and close it", [[{ window: "Notepad", steps: [{ do: "keys", keys: ["alt+f4"] }] }]]);
  is("closing it: a question, and a no keeps it", close.asked.length === 1 && /said no/i.test(close.gave[0] ?? ""), close);
} catch (e) { is("no error", false, String(e)); }
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
