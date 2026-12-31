/** Types in "nabih" in a real console (ConPTY on Windows): a request, a confirmation with the keyboard, /undo, /exit. */
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
const pty = createRequire(path.resolve("package.json"))("@lydell/node-pty");
const [dir, plan] = process.argv.slice(2);
const win = process.platform === "win32";
const t = pty.spawn(win ? "cmd.exe" : "sh", [], { name: "xterm-256color", cols: 110, rows: 40, cwd: dir, env: { ...process.env, NABIH_TEST: "1" } });
let buf = "";
let all = "";
let ended = false;
let last = 0;
t.onData((d) => ((buf += d), (all += d), (last = Date.now())));
t.onExit(() => (ended = true));
// The Windows console sends cursor moves in place of spaces: the text is compared without any space.
// eslint-disable-next-line no-control-regex
const plain = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g, "");
// The lines above are drawn again with every new line: what is waited for counts once the screen is still.
const wait = async (re, what, still = 600) => {
  for (let i = 0; i < 400; i++) {
    if (Date.now() - last >= still && re.test(plain(buf).replace(/\s+/g, ""))) return void (buf = "");
    await new Promise((r) => setTimeout(r, 100));
  }
  console.log(plain(all).slice(-3000));
  console.log(`FAILED: ${what}`);
  process.exit(1);
};
const calls = (c) => fs.writeFileSync(plan, JSON.stringify({ calls: c }));
const has = (f) => fs.existsSync(path.join(dir, f));
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) {
    console.log(plain(all).slice(-3000));
    process.exit(1);
  }
};
const type = (s) => t.write(s);
const enter = win ? "nabih\r" : `node ${path.resolve("cli/nabih.mjs")}\r`;

type(enter);
await wait(/›/, "the prompt");
calls([{ name: "delete_files", arguments: { paths: ["notes.txt"] } }]);
type("delete notes.txt\r");
await wait(/Doit\?/, "the question");
type("n");
await wait(/Finished.*›/, "the answer after no");
check(has("notes.txt"), "no = not deleted");
type("delete notes.txt\r");
await wait(/Doit\?/, "the question again");
type("y");
await wait(/Finished.*›/, "the answer after yes");
check(!has("notes.txt"), "yes = deleted");
type("/undo\r");
await wait(/Undone.*›/, "undo");
check(has("notes.txt"), "undo = back");
calls([{ name: "run_command", arguments: { command: win ? "ping -n 60 127.0.0.1" : "sleep 60" } }]);
type("run the command ping\r");
// Nothing is deleted or closed: it does not ask.
await wait(/RUNthiscommand.*yes·auto/, "the command starts without a question", 0);
await new Promise((r) => setTimeout(r, 2500));
type("\x1b");
await wait(/Stopped.*›/, "Esc");
check(true, "Esc stops a command");
calls([]);
type("hello\r");
await wait(/hello.*Finished.*›/, "typing after Esc");
check(true, "typing after Esc");
type("again\r");
await wait(/again.*Finished/, "an answer", 0);
type("/effort low\r");
await wait(/Effort:low.*›/, "what is typed before the end of the answer");
check(true, "typed before the end of the answer = not lost");
type("سلام عليكم\r");
// In the order in which it is seen, when the window does not do it.
await wait(/(سلام|م\ufefcس).*Finished.*›/, "Arabic");
check(true, "Arabic from the keyboard");
check(/Nabih.*mediumeffort/.test(plain(all).replace(/\s+/g, "")), "the name at the top");
type("/models\r");
await wait(/Choosethemodel/, "the list of models");
type("\x1b[B");
await new Promise((r) => setTimeout(r, 300));
type("\r");
await wait(/Model:.*›/, "a model chosen with the keys");
check(true, "/models with the arrow keys");
type("/effort low\r");
await wait(/Effort:low.*›/, "/effort low");
type("/effort medium\r");
await wait(/Effort:medium.*›/, "/effort medium");
check(true, "/effort");
type("/exit\r");
await wait(/Bslama/, "goodbye");
type("exit\r");
await new Promise((r) => setTimeout(r, 1500));
check(ended, "back to cmd");
process.exit(0);
