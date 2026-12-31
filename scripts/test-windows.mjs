/** Used by test-windows.ps1: nabih in a console, choosing models and asking. */
import { createRequire } from "node:module"; import path from "node:path"; import fs from "node:fs";
const pty = createRequire(path.resolve("package.json"))("@lydell/node-pty"); const [dir, log] = process.argv.slice(2);
const t = pty.spawn("cmd.exe", [], { name: "xterm-256color", cols: 110, rows: 40, cwd: dir, env: process.env }); let b = "";
t.onData((d) => (b += d)); const plain = () => b.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, "").replace(/\s+/g, "");
const wait = async (re) => { for (let i = 0; i < 900; i++) { if (re.test(plain())) return void (b = ""); await new Promise((r) => setTimeout(r, 100)); } console.log("TIMEOUT", re, plain().slice(-600)); process.exit(1); };
const say = (s) => fs.appendFileSync(log, `${new Date().toTimeString().slice(0, 8)}.0 --- ${s}\n`);
say("nabih"); await wait(/>/); t.write("nabih --fast\r"); await wait(/Nabih.*›/); await new Promise((r) => setTimeout(r, 6000));
for (const m of ["qwen2.5:0.5b", "second"]) { say(`select ${m}`); t.write(`/model ${m}\r`); await wait(/Model:.*›/); say("ask"); t.write("who is Q159421 in gg.txt\r"); await wait(/writteninthefile[\s\S]*›|✖/); await new Promise((r) => setTimeout(r, 3000)); }
console.log(plain().slice(-300)); process.exit(0);
