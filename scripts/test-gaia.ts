/** npx tsx scripts/test-gaia.ts: "nabih gaia" from the key to the score, with invented questions, a stand-in for Hugging Face and one for the model. */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
const { right, finalOf } = await import("../server/gaia.ts");
is("numbers", right("$1,500", "1500") && right("42.0", "42") && !right("41", "42") && !right("about 42", "42") && !right("", "0"));
is("words", right("The  Big-House.", "the big house") && !right("house", "the big house"));
is("lists", right("apple,pear", "apple, pear") && !right("pear, apple", "apple, pear") && !right("apple", "apple, pear") && right("1, 2", "1,2"));
is("the last line", finalOf("FINAL ANSWER: no\nthen\n**FINAL ANSWER:** *42*") === "42" && finalOf("Final answer: Paris.") === "Paris" && finalOf("nothing") === "" && finalOf("FINAL ANSWER: 3.5") === "3.5", [finalOf("**FINAL ANSWER:** *42*"), finalOf("Final answer: Paris.")]);

const home = fs.mkdtempSync(path.join(os.tmpdir(), "nabih gaia ")), table = Buffer.from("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Z0FBQUFFQUFBQXhQNy8vd0FBQVEwVUFBQUFLQUFBQUFRQUFBQUJBQUFBSUFBQUFCSUFBQUJCYm01dmRHRjBiM0lnVFdWMFlXUmhkR0VBQU1UKy8vLzgvdi8vQUFBQkJSQUFBQUFZQUFBQUJBQUFBQUFBQUFBRkFBQUFVM1JsY0hNQUFBRHMvdi8vSlAvLy93QUFBUVVRQUFBQUhBQUFBQVFBQUFBQUFBQUFDUUFBQUdacGJHVmZjR0YwYUFBQUFCai8vLzlRLy8vL0FBQUJCUkFBQUFBY0FBQUFCQUFBQUFBQUFBQUpBQUFBWm1sc1pWOXVZVzFsQUFBQVJQLy8vM3ovLy84QUFBRUZFQUFBQUNBQUFBQUVBQUFBQUFBQUFBd0FBQUJHYVc1aGJDQmhibk4zWlhJQUFBQUFkUC8vLzZ6Ly8vOEFBQUVGRUFBQUFCZ0FBQUFFQUFBQUFBQUFBQVVBQUFCTVpYWmxiQUFBQUp6Ly8vL1UvLy8vQUFBQkJSQUFBQUFjQUFBQUJBQUFBQUFBQUFBSUFBQUFVWFZsYzNScGIyNEFBQUFBeVAvLy94QUFGQUFJQUFZQUJ3QU1BQUFBRUFBUUFBQUFBQUFCQlJBQUFBQWNBQUFBQkFBQUFBQUFBQUFIQUFBQWRHRnphMTlwWkFBRUFBUUFCQUFBQUFBQUFBQT0AGCBwYXJxdWV0LWNwcC1hcnJvdyB2ZXJzaW9uIDI3LjAuMBl8HAAAHAAAHAAAHAAAHAAAHAAAHAAAADQGAABQQVIx", "base64");
const asked: string[] = [], keys = new Set<string>();
let accepted = false, broken = false;
const face = http.createServer((req, res) => {
  const key = String(req.headers.authorization ?? "");
  keys.add(key);
  if (key !== "Bearer hf_invented") return void res.writeHead(401).end();
  if (!accepted) return void res.writeHead(403).end();
  res.end(req.url!.endsWith(".parquet") ? table : "what,amount\nroof,1000\ndoor,500\n");
}).listen(0);
const ollama = http.createServer((req, res) => {
  let b = "";
  req.on("data", (c) => (b += c)).on("end", () => {
    if (req.url === "/api/tags") return void res.end(JSON.stringify({ models: [{ name: "qwen3:8b", model: "qwen3:8b", size: 1, details: { family: "qwen3" } }] }));
    if (req.url === "/api/show") return void res.end(JSON.stringify({ capabilities: ["completion", "tools"], model_info: {} }));
    if (req.url !== "/api/chat") return void res.end("{}");
    const m = JSON.parse(b), text = JSON.stringify(m.messages), last = String(m.messages.filter((x: any) => x.role === "user").at(-1)?.content ?? "");
    if (!m.messages.length) return void res.end(JSON.stringify({ done: true }));
    if (broken) return void res.writeHead(500).end(JSON.stringify({ error: "the model crashed" }));
    asked.push(text);
    const say = (content: string) => res.end(`${JSON.stringify({ message: { role: "assistant", content }, done: false })}\n${JSON.stringify({ done: true, prompt_eval_count: 1, eval_count: 1 })}\n`);
    say(/Freedonia/.test(text) ? "FINAL ANSWER: Gotham" : /total in the file/.test(text) ? "It is the sum.\nFINAL ANSWER: 1,500" : /Which fruits/.test(text) ? "**FINAL ANSWER:** apple, pear" : /only the last line/.test(last) ? "FINAL ANSWER: 42" : "It is forty-two.");
  });
}).listen(0);
await new Promise((r) => setTimeout(r, 200));
const at = (s: http.Server) => `http://127.0.0.1:${(s.address() as any).port}`;
const state = path.join(home, "state");
fs.mkdirSync(state, { recursive: true });
fs.writeFileSync(path.join(state, "memory.json"), JSON.stringify(["The user is called Sara Example"]));
const env = { ...process.env, HOME: home, USERPROFILE: home, NABIH_STATE_DIR: state, OLLAMA_HOST_URL: at(ollama), OLLAMA_MODEL: "qwen3:8b", NABIH_GAIA_URL: at(face), NABIH_ENGINE: process.execPath, NO_COLOR: "1" };
delete (env as any).HF_TOKEN;
const engine = path.join(home, "engine.sh");
fs.writeFileSync(engine, `#!/bin/sh\nexec "${process.execPath}" "${path.resolve("electron/engine.mjs")}"\n`, { mode: 0o755 });
env.NABIH_ENGINE = engine;
const run = (args: string[], more = {}) => new Promise<{ code: number; text: string }>((ok) => {
  let text = "";
  const p = spawn(process.execPath, ["cli/nabih.mjs", ...args], { env: { ...env, ...more }, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.on("data", (d) => (text += d)); p.stderr.on("data", (d) => (text += d));
  p.on("close", (code) => ok({ code: code ?? 1, text }));
});

let r = await run(["gaia"]);
is("without a key it says where to get one, and starts nothing", r.code === 1 && /accept the rules/.test(r.text) && /settings\/tokens/.test(r.text) && !asked.length, r);
r = await run(["gaia"], { HF_TOKEN: "hf_wrong" });
is("a wrong key is told", r.code === 1 && /does not take this key/.test(r.text) && !/hf_wrong/.test(r.text), r);
r = await run(["gaia"], { HF_TOKEN: "hf_invented" });
is("rules not accepted yet is told", r.code === 1 && /rules of the test are not accepted/.test(r.text), r);
accepted = true;
r = await run(["gaia", "2"], { HF_TOKEN: "hf_invented" });
is("only the first two", r.code === 0 && /2 of 2 right \(100\.0 %\)/.test(r.text) && /2 questions are left/.test(r.text), r);
is("no last line: it is asked for once more", asked.some((t) => /only the last line/.test(t)));
is("what Nabih knows of the user is not told", !asked.some((t) => /Sara Example/.test(t)));
is("the right answers are not told to the model", !asked.some((t) => /Fredville/.test(t)));
broken = true;
r = await run(["gaia"]);
is("a crash of the model is no wrong answer", r.code === 1 && /Stopped at question 3/.test(r.text) && !/3 +✗/.test(r.text), r);
broken = false;
r = await run(["gaia"]);
is("it goes on, without a key, to the score", r.code === 0 && /2 are answered already/.test(r.text) && /3 of 4 right \(75\.0 %\)/.test(r.text) && /right: Fredville/.test(r.text) && /Atomic Agent 37 of 53/.test(r.text), r);
is("the file of the question was there for its own question only", asked.filter((t) => /t3\.csv/.test(t)).every((t) => /total in the file/.test(t)) && asked.some((t) => /t3\.csv/.test(t)));
const n = asked.length;
r = await run(["gaia"]);
is("again: only the score", r.code === 0 && /answered already/.test(r.text) && asked.length === n, r);
r = await run(["gaia", "1", "again"]);
is("again from the beginning", r.code === 0 && /1 of 1 right/.test(r.text) && asked.length > n, r);
const all = fs.readdirSync(state, { recursive: true }).map((f) => path.join(state, String(f))).filter((f) => fs.statSync(f).isFile());
is("the key is written nowhere", keys.has("Bearer hf_invented") && !all.some((f) => fs.readFileSync(f).includes("hf_invented")));
is("the memory of the user is as before", fs.readFileSync(path.join(state, "memory.json"), "utf-8").includes("Sara Example"));

// The key typed in a real terminal, never shown.
const pty = (() => { try { return createRequire(path.resolve("package.json"))("@lydell/node-pty"); } catch { return null; } })();
if (pty) {
  fs.rmSync(path.join(state, "gaia"), { recursive: true, force: true });
  let text = "", sent = false;
  const t = pty.spawn(process.execPath, ["cli/nabih.mjs", "gaia", "1"], { name: "xterm-256color", cols: 110, rows: 40, cwd: process.cwd(), env: { ...env, NABIH_ARABIC: "0" } });
  const code = await new Promise((ok) => { t.onData((d: string) => { text += d; if (!sent && /Hugging Face key: paste/.test(text)) (sent = true), setTimeout(() => t.write("hf_invented\r"), 300); }); t.onExit((e: any) => ok(e.exitCode)); setTimeout(() => ok("late"), 60_000); });
  is("pasted in a terminal: not shown, and it starts", code === 0 && /1 of 1 right/.test(text) && !/hf_invented/.test(text), [code, text.slice(-900)]);
}
face.close(); ollama.close();
fs.rmSync(home, { recursive: true, force: true });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
