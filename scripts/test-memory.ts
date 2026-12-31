/** npx tsx scripts/test-memory.ts: a model leaves the memory when Nabih is closed, when asked, and sooner when little is left. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nabih memory "));
process.env.TMPDIR = process.env.TEMP = process.env.TMP = tmp;
process.env.NABIH_WORK_DIR = path.join(tmp, "work");
let held: string[] = [], asked: string[] = [];
const ollama = http.createServer(async (req, res) => {
  let b = "";
  for await (const c of req) b += c;
  const q = b ? JSON.parse(b) : {};
  if (req.url === "/api/tags") return void res.end(JSON.stringify({ models: [{ name: "small:1b", size: 1, details: {} }] }));
  if (req.url === "/api/ps") return void res.end(JSON.stringify({ models: held.map((name) => ({ name })) }));
  if (req.url === "/api/show") return void res.end(JSON.stringify({ capabilities: ["completion"], details: {} }));
  if (q.model) { asked.push(`${q.model} ${q.keep_alive}`); held = held.filter((m) => m !== q.model); if (q.keep_alive !== 0) held.push(q.model); }
  res.end(`${JSON.stringify({ message: { role: "assistant", content: "ok" }, done: true })}\n`);
});
await new Promise<void>((ok) => ollama.listen(0, "127.0.0.1", ok));
process.env.OLLAMA_HOST = `http://127.0.0.1:${(ollama.address() as any).port}`;
const { freeMemory, letGo, tooLong, watchMemory } = await import("../server/letGo.ts"), { localChat, used } = await import("../server/llama.ts");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1500)}`); if (!ok) bad++; };
const GB = 2 ** 30, min = 60_000, talk = async () => { await (await localChat({ model: "small:1b", messages: [] }, new AbortController().signal)).text(); };

is("little memory left: after 5 minutes; else it waits", tooLong(6 * min, 2 * GB, 32 * GB) && !tooLong(4 * min, 2 * GB, 32 * GB) && !tooLong(20 * min, 12 * GB, 32 * GB));
await talk(); held.push("other:7b");
let r = await freeMemory();
is("the model Nabih loaded leaves, the one of another program stays", r.freed.join() === "small:1b" && held.join() === "other:7b" && !used.size, [r, held, asked]);
asked = []; await freeMemory(); is("nothing loaded: nothing is asked", !asked.length, asked);

const sleeper = () => spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
const alive = (p: number) => { try { process.kill(p, 0); return true; } catch { return false; } };
const wait = async (f: () => boolean, ms = 4000) => { for (const t = Date.now() + ms; Date.now() < t && !f(); ) await new Promise((k) => setTimeout(k, 50)); return f(); };
watchMemory();
const own = sleeper(); let ended = false; own.once("exit", () => (ended = true));
(globalThis as any).nabihOllama = own.pid;
await talk(); await letGo();
is("closed: the model leaves; an Ollama that works for another program goes on", held.join() === "other:7b" && alive(own.pid!), held);
held = []; watchMemory(); await talk(); await letGo();
is("  an Ollama that Nabih started is closed too", !held.length && await wait(() => ended), held);
watchMemory();
const two = sleeper(); fs.writeFileSync(path.join(tmp, "nabih-on", String(two.pid)), "");
await talk(); await letGo();
is("another Nabih is open: its model stays", held.join() === "small:1b", held);
two.kill(); await wait(() => !alive(two.pid!)); await letGo();
is("  the last one that closes frees it", !held.length, held);

// The program itself, when it was built: its window is closed.
if (fs.existsSync("build/server.mjs") && process.argv.includes("--app")) {
  const electron = (await import("electron")).default as unknown as string, start = async (file: string, env: object) => {
    asked = []; held = [];
    const p = spawn(electron, ["--no-sandbox", file], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] }) as any;
    p.said = ""; for (const s of [p.stdout, p.stderr]) s.on("data", (d: Buffer) => (p.said += d));
    p.over = false; p.once("exit", () => (p.over = true));
    return p;
  };
  const home = path.join(tmp, "home"); fs.mkdirSync(home, { recursive: true });
  const file = path.join(tmp, "close.mjs");
  fs.writeFileSync(file, `import { app, BrowserWindow } from "electron";\nimport { pathToFileURL } from "node:url";\napp.setPath("userData", ${JSON.stringify(home)});\nawait import(pathToFileURL(${JSON.stringify(path.resolve("electron/desktop.mjs"))}).href);\nconst t = setInterval(async () => { const w = BrowserWindow.getAllWindows().find((x) => /localhost/.test(x.webContents.getURL())); if (!w || w.webContents.isLoading()) return; clearInterval(t); await fetch(new URL("/api/ready", w.webContents.getURL()), { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"model":"small:1b"}' }); setTimeout(() => w.close(), 1500); }, 200);\n`);
  const p = await start(file, {});
  is("the window is closed: the program ends", await wait(() => p.over, 45_000), p.said.slice(-1200));
  is("  and the model it had loaded is gone", asked.at(-1) === "small:1b 0" && asked.includes("small:1b 30m") && !held.length, [asked, held]);
  if (!p.over) p.kill();
}
ollama.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
