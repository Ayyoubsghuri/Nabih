/** npx tsx scripts/test-talk.ts: a conversation goes on. "Complete it", a cut-off work, a restart, a search left over from before: what a model of this computer really receives. */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih talk "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1500)}`); if (!ok) bad++; };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What the model answers, one after the other; it then says "Done." hang: it never ends. */
let held: object[] = [], loads: any[] = [];
let next: Array<Record<string, any> | "hang"> = [], got: any[] = [];
const ollama = http.createServer(async (q, r) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (q.url === "/api/ps") return void r.end(JSON.stringify({ models: held }));
  if (q.url === "/api/generate") return void (loads.push(JSON.parse(b)), r.end("{}"));
  if (q.url !== "/api/chat") return void r.end("{}");
  const j = JSON.parse(b);
  if (j.format) return void r.end(JSON.stringify({ message: { content: "{}" }, done: true }) + "\n");
  got.push(j);
  const say = next.shift() ?? { content: "Done." };
  if (say === "hang") return void r.write(JSON.stringify({ message: { content: "" } }) + "\n");
  r.end(JSON.stringify({ message: say }) + "\n" + JSON.stringify({ message: {}, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => ollama.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(ollama.address() as any).port}`;
const { goesOn, beginStory, replay } = await import("../server/story.ts");
const { setFurther, goFurther } = await import("../server/webKnow.ts");
const { startServer } = await import("../server/app.ts");
const port = await startServer({ port: 0, production: true });

for (const t of ["continue", "Complete it", "complete it please", "you didn't complete it", "finish the rest", "you did not finish", "it's not complete, continue", "go on", "try again", "continue the task", "termine le travail", "la suite", "tu n'as pas terminé", "كمل", "أكمل العمل", "ما كملتيش", "عاود"]) is(`about the request before: ${t}`, goesOn(t));
for (const t of ["hello", "thanks", "write a complete report about the water in Morocco", "translate it to French", "find the rest of the prices on jumia and marjane", "what is a continue statement in python", "add a total column", "make a presentation about tea", ""]) is(`not that: ${t}`, !goesOn(t));

const chat = async (session: string, messages: object[], stopAfter = 0) => {
  got = [];
  const stop = new AbortController();
  const run = fetch(`http://127.0.0.1:${port}/api/chat`, { method: "POST", signal: stop.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { model: "fake:1b", planFirst: false, reviewWork: false }, session, messages }) }).then((r) => r.text()).catch(() => "");
  if (stopAfter) { await wait(stopAfter); stop.abort(); await run; await wait(300); }
  return run;
};
const u = (content: string) => ({ role: "user", content }), a = (content: string) => ({ role: "assistant", content });
const call = (name: string, args: object) => ({ content: "", tool_calls: [{ function: { name, arguments: args } }] });
const files = path.join(box, "resultats");
const TASK = "make an excel file with the villages and their number of families";
const ready = async (model: string) => { loads = []; await fetch(`http://127.0.0.1:${port}/api/ready`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model }) }); await wait(400); return loads; };
try {
  await ready("fake:1b");
  is("the model is loaded ahead, with the room of a question", loads.length === 1 && loads[0].model === "fake:1b" && !loads[0].prompt, loads);
  const room = loads[0]?.options?.num_ctx;
  is("an online model loads nothing here", !(await ready("claude:test-model")).length, loads);
  held = [{ name: "other:7b" }];
  is("Ollama is busy: nothing is moved", !(await ready("fake:1b")).length, loads);
  held = [];
  await chat("t0", [u("hello")]);
  is("the question has the same room: it is not loaded twice", room === got[0]?.options?.num_ctx, [room, got[0]?.options]);
  // Cut off after its first file.
  next = [call("create_spreadsheet", { name: "villages.xlsx", columns: ["Village", "Families"], rows: [["Ait Test", 41], ["Oued Essai", 17]] }), "hang"];
  await chat("t1", [u(TASK)], 3500);
  is("the first step was done before the stop", fs.existsSync(path.join(files, "villages.xlsx")), fs.existsSync(files) && fs.readdirSync(files));
  await chat("t1", [u(TASK), u("continue")]);
  let m = got[0]?.messages ?? [], said = m.at(-1)?.content ?? "";
  is("it gets its own step back, with its result", m.some((x: any) => x.tool_calls?.[0]?.function?.name === "create_spreadsheet") && m.some((x: any) => x.role === "tool" && /villages\.xlsx/.test(x.content)), m.slice(1));
  is("and what \"continue\" means", said.startsWith("continue") && said.includes(TASK) && /cut off before the end/.test(said), said);
  is("calls, results and answers follow each other", m.slice(1).map((x: any) => x.role).join() === "user,assistant,tool,assistant,user", m.map((x: any) => x.role));
  is("it is not told to make the file again", got.length === 1, got.map((g) => g.messages.at(-1)));
  is("it has the tools of the request", got[0].tools?.some((t: any) => t.function.name === "create_spreadsheet"));
  // Another "continue" is still about the same request.
  await chat("t1", [u(TASK), u("continue"), a("Done."), u("you didn't complete it")]);
  said = got[0]?.messages.at(-1)?.content ?? "";
  is("a second time: still the same request", said.includes(TASK) && /not complete/.test(said), said);
  // Short words about the work just done.
  await chat("t1", [u(TASK), u("continue"), a("Done."), u("you didn't complete it"), a("Done."), u("which one has more families?")]);
  is("a new question is left as it is", !/earlier request/.test(got[0]?.messages.at(-1)?.content ?? "?"), got[0]?.messages.at(-1));
  // The answer to a question finds what the tool gave.
  next = [call("list_files", {})];
  await chat("t2", [u("which files do I have here?")]);
  await chat("t2", [u("which files do I have here?"), a("One file."), u("and the biggest one?")]);
  m = got[0]?.messages ?? [];
  is("the next question sees the result of the tool before", m.slice(1).map((x: any) => x.role).join() === "user,assistant,tool,assistant,user" && m.find((x: any) => x.role === "tool")?.tool_name === "list_files", m.slice(1));
  // A search left over from another request.
  setFurther({ name: "web_search", args: { query: "laptops" } });
  await chat("t3", [u("what is the capital of France?")]);
  is("a search left over from before does not start again", goFurther() === null && !got.some((g) => JSON.stringify(g.messages).includes("laptops")), got.map((g) => g.messages.slice(1)));
  is("a new conversation sees nothing of the others", !/villages|list_files/.test(JSON.stringify(got[0].messages.slice(1))), got[0].messages.slice(1));
  // Nabih was closed in the middle: the file says "working".
  const s = beginStory("t4", ["count the wells"]);
  s.event({ type: "tool_call", toolCall: { id: "1", name: "read_excel", arguments: { path: "uploads/wells.xlsx" } } });
  s.event({ type: "tool_result", toolCall: { id: "1", status: "completed", result: { output: "12 wells", files: [] } } });
  await chat("t4", [u("count the wells"), a("I am reading"), u("كمل")]);
  m = got[0]?.messages ?? [];
  is("after a restart it goes on with what was read", /12 wells/.test(JSON.stringify(m)) && /cut off/.test(m.at(-1).content), m.slice(1));
  // A message changed by the user: what followed it is gone.
  await chat("t4", [u("count the trees")]);
  is("a message that was changed: nothing of the old one", !/wells/.test(JSON.stringify(got[0].messages.slice(1))), got[0].messages.slice(1));
  is("the results are cut to the room there is", JSON.stringify(replay({ ask: "", task: "", end: "done", at: 0, steps: Array.from({ length: 30 }, () => ({ name: "x", args: {}, ok: true, text: "y".repeat(4000), files: [] })) }, 6000, () => true)).length < 9000);
  await fetch(`http://127.0.0.1:${port}/api/talks/forget`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: ["t1"] }) });
  is("a deleted conversation is forgotten", !beginStory("t1", [TASK, "continue"]).last);
} catch (e: any) {
  is("no error", false, e?.stack ?? String(e));
}
console.log(bad ? `${bad} BAD` : "all right");
fs.rmSync(box, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
