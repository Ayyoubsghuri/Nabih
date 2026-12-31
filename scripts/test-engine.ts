/**
 * npx tsx scripts/test-engine.ts: the same model by Ollama and by llama.cpp. Needs an Ollama that runs (OLLAMA_HOST) with the model
 * of NABIH_TEST_MODEL, and llama-server (bin/llama or NABIH_LLAMA_SERVER). Without them, only what needs no model is tried.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.env.NABIH_WORK_DIR ??= fs.mkdtempSync(path.join(os.tmpdir(), "nabih engine "));
const { chooseEngine, engineState, heldByLlama, loadLlama, localChat, readModelfile, stopLlama, testEngines, toLlama, wholeChat } = await import("../server/llama.ts");
const { chatOnCard, dropChat, llamaServer } = await import("../server/darija.ts"), { OLLAMA_HOST } = await import("../server/config.ts");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 900)}`); if (!ok) bad++; };
const f = readModelfile('# FROM other\nFROM C:\\Users\\Ana B\\.ollama\\models\\blobs\\sha256-aa\nFROM "/m/blobs/sha256-bb"\nTEMPLATE """x"""\nADAPTER /m/l', 'temperature                    0.6\nstop                           "<|im_end|>"\nstop "b"');
is("the files and the settings of a model of Ollama", /sha256-aa$/.test(f.model) && f.froms.length === 2 && f.extra[0] === "/m/l" && f.params.temperature === 0.6 && (f.params.stop as string[]).join() === "<|im_end|>,b", f);
const o: any = toLlama({ model: "m", think: false, format: { type: "object" }, options: { num_predict: 9, temperature: 0.1, num_ctx: 5 }, messages: [{ role: "user", content: "a", images: ["/9j/x"] }, { role: "assistant", content: "", tool_calls: [{ function: { name: "f", arguments: { q: 1 } } }, { function: { name: "g", arguments: {} } }] }, { role: "tool", content: "r1" }, { role: "tool", content: "r2" }] }, { temperature: 1, top_k: 20 });
is("a request in the words of llama.cpp", o.max_tokens === 9 && o.temperature === 0.1 && o.top_k === 20 && o.chat_template_kwargs.enable_thinking === false && o.response_format.type === "json_schema" && /^data:image\/jpeg/.test(o.messages[0].content[0].image_url.url) && o.messages[1].tool_calls[1].id === o.messages[3].tool_call_id && !("num_ctx" in o), o);
const model = process.env.NABIH_TEST_MODEL ?? "";
if (model && llamaServer() && (await fetch(`${OLLAMA_HOST}/api/version`).then((r) => r.ok, () => false))) {
  const stay = new AbortController().signal;
  const ask = async (body: object, signal = stay) => {
    const r = await localChat({ model, stream: true, options: { num_ctx: 4096, temperature: 0, num_predict: 300 }, ...body }, signal);
    const rows = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
    return { ok: r.ok, error: rows.find((x) => x.error)?.error, text: rows.map((x) => x.message?.content ?? "").join(""), thought: rows.map((x) => x.message?.thinking ?? "").join(""), calls: rows.flatMap((x) => x.message?.tool_calls ?? []), last: rows.at(-1), n: rows.length };
  };
  const user = (content: string) => [{ role: "user", content }];
  const tools = [{ type: "function", function: { name: "get_weather", description: "The weather of a city", parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } } }];
  await chooseEngine("ollama");
  let r = await ask({ think: false, messages: user("What is the capital of France? One word.") });
  is("by Ollama", /paris/i.test(r.text) && !heldByLlama(), r);
  await chooseEngine("llama");
  is("chosen, and kept", engineState().use === "llama" && engineState().possible, engineState());
  is("loaded before the first question", (await loadLlama(model)) === true && heldByLlama()?.name === model, engineState());
  r = await ask({ think: false, messages: user("What is the capital of France? One word.") });
  is("by llama.cpp, word by word, without thinking", /paris/i.test(r.text) && !r.thought && r.last.done && r.last.eval_count > 0, r);
  is("  and Ollama holds nothing meanwhile", !((await (await fetch(`${OLLAMA_HOST}/api/ps`)).json()) as any).models?.length);
  r = await ask({ think: true, messages: user("Is 17 a prime number? Think briefly.") });
  is("the thinking is apart from the answer", r.thought.length > 20 && !/<think>/.test(r.text), r);
  r = await ask({ think: false, tools, messages: user("What is the weather in Rabat now? Use the tool.") });
  is("a tool is called", r.calls[0]?.function.name === "get_weather" && /rabat/i.test(r.calls[0].function.arguments.city), r);
  r = await ask({ think: false, tools, messages: [...user("What is the weather in Rabat now?"), { role: "assistant", content: "", tool_calls: r.calls }, { role: "tool", tool_name: "get_weather", content: "31 degrees, sunny" }] });
  is("  and its result is read", /31/.test(r.text), r);
  r = await ask({ think: false, format: { type: "object", properties: { city: { type: "string" }, n: { type: "integer" } }, required: ["city", "n"] }, messages: user("A city of Morocco and the number 7, as JSON.") });
  is("a form is filled in", (() => { try { return JSON.parse(r.text).n !== undefined; } catch { return false; } })(), r);
  r = await ask({ think: false, options: { num_predict: 10, temperature: 0 }, messages: user("كتب رسالة طويلة عن البحر") });
  is("cut where it was asked to be", r.last.done_reason === "length" && r.last.eval_count <= 10, r.last);
  r = await ask({ think: false, messages: user("word ".repeat(60_000)) });
  is("too long is said as Ollama says it", !r.ok && /context size/i.test(r.error), r.error);
  const w: any = await (await wholeChat({ model, messages: user("Say yes."), think: false, options: { temperature: 0, num_predict: 20 } }, stay)).json();
  is("whole at once", /yes/i.test(w.message.content), w);
  const cut = new AbortController();
  setTimeout(() => cut.abort(), 700);
  const t = Date.now();
  await ask({ think: false, options: { num_predict: 3000 }, messages: user("Write a very long story.") }, cut.signal).catch(() => null);
  is("stopped at once by the user", Date.now() - t < 2500, Date.now() - t);
  r = await ask({ think: false, messages: user("What is 2+2? Only the number.") });
  is("  and it goes on with the next question", /4/.test(r.text), r);
  const two = await Promise.all(["France", "Spain"].map((c) => ask({ think: false, messages: user(`Capital of ${c}? One word.`) })));
  is("two questions at once, one engine", /paris/i.test(two[0].text) && /madrid/i.test(two[1].text), two.map((x) => x.text));
  await dropChat(await chatOnCard());
  is("the graphics card is given back when another work needs it", !heldByLlama());
  is("  and nothing is left running", !engineState().running);
  // A model it cannot read: Ollama answers, and the settings say why.
  const real = process.env.NABIH_LLAMA_SERVER;
  if (process.platform !== "win32") {
    const no = path.join(process.env.NABIH_WORK_DIR!, "broken");
    fs.writeFileSync(no, "#!/bin/sh\necho 'error: unknown model architecture' >&2\nexit 1\n", { mode: 0o755 });
    process.env.NABIH_LLAMA_SERVER = no;
    r = await ask({ think: false, messages: user("What is the capital of France? One word.") });
    is("what llama.cpp cannot load is answered by Ollama", /paris/i.test(r.text) && /unknown model architecture/.test(engineState().refused[0]?.why), [r.text, engineState()]);
    process.env.NABIH_LLAMA_SERVER = real;
    await chooseEngine("llama");
    is("  and is tried again when it is chosen again", !engineState().refused.length);
  }
  await testEngines(model, true);
  const { rows } = engineState().test;
  if (process.env.NABIH_TEST_TWICE) {
    await testEngines(model, true);
    console.log("speed again:", JSON.stringify(engineState().test.rows));
  }
  console.log("speed:", JSON.stringify(rows));
  is("the test gives a speed for both", rows.length === 2 && rows.every((x) => x.write > 0 && x.read > 0), rows);
  await stopLlama();
} else console.log("no Ollama with a model here, or no llama-server: only the words were tried");
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
