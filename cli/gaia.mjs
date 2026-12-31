/** nabih gaia: the 53 questions of GAIA level 1, one after another, with the score at the end. It goes on where it was stopped. */
import fs from "node:fs";
import path from "node:path";

const PAGE = "https://huggingface.co/datasets/gaia-benchmark/GAIA";
const MINUTES = Number(process.env.NABIH_GAIA_MINUTES) || 15;
const HOW = `\n\nWork it out with your tools: search the web, open the pages, read the file. Do not guess and do not ask me anything. At the very end write one line:\nFINAL ANSWER: the answer alone, as short as possible: a number (digits, no thousands separator, no unit unless it is asked for), a few words, or a list with commas. No article, no abbreviation, no sentence.`;
const time = (ms) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

/** One question, in a conversation of its own. */
async function ask(call, model, n, q, onStep, stop) {
  const messages = [{ role: "user", content: `${q.question}${q.file ? `\n\n(The file is in this folder: ${q.file})` : ""}${HOW}` }], session = `gaia-${Date.now().toString(36)}-${n}`;
  const limit = AbortSignal.any([stop, AbortSignal.timeout(MINUTES * 60_000)]);
  let all = "", peeked = false, problem = "";
  for (let turn = 0; turn < 2; turn++) {
    let said = "", buf = "";
    try {
      const res = await call("/api/chat", { messages, session, settings: { model: model || undefined, thinkingLevel: "medium", effort: "medium" } }, limit), dec = new TextDecoder();
      for await (const part of res.body) {
        buf += dec.decode(part, { stream: true });
        const blocks = buf.split("\n\n");
        buf = blocks.pop();
        for (const b of blocks) {
          if (!b.startsWith("data: ")) continue;
          const e = JSON.parse(b.slice(6));
          if (e.type === "text_delta") said += e.text;
          else if (e.type === "tool_call") onStep(e.toolCall.displayName);
          else if (e.type === "tool_result" && /gaia-benchmark|gaia[_ -](?:validation|level ?1)/i.test(`${JSON.stringify(e.toolCall.arguments ?? {})}${e.toolCall.result?.output ?? ""}`)) peeked = true;
          // Nobody sits there: what is harmless goes on, what deletes or sends does not.
          else if (e.type === "confirm") await call("/api/confirm", { id: e.id, ok: !e.danger && !e.must && !e.words });
          else if (e.type === "error") problem = String(e.error);
        }
      }
    } catch (e) {
      if (stop.aborted) throw e;
      return { text: all + said, peeked, problem: limit.aborted ? `more than ${MINUTES} minutes` : String(e?.message ?? e) };
    }
    all += `${said}\n`;
    if (problem || /FINAL\s+ANSWER/i.test(said)) break;
    messages.push({ role: "assistant", content: said }, { role: "user", content: "Now only the last line, from what you found:\nFINAL ANSWER: …" });
  }
  return { text: all, peeked, problem };
}

/** ui: what the terminal lends (call, print, secret, spin, colours, keys). Gives the exit code. */
export async function gaia(args, ui) {
  const { call, print, secret, spin, model, bold, dim, green, red, orange, stop } = ui, post = async (b) => (await call("/api/gaia", b)).json();
  const again = args.includes("again"), few = Number(args.find((a) => /^\d+$/.test(a))) || 0;
  print(`  ${bold("GAIA, level 1")}: 53 questions, each with one right answer. Model: ${bold(model || "none")}`);
  let got = await post({ do: "load", key: process.env.HF_TOKEN || "" });
  if (got.need) {
    print(`\n  The first time, the questions come from Hugging Face (free):\n  1. Open ${orange(PAGE)} , sign in and accept the rules.\n  2. Make a key of the kind ${bold("Read")}: ${orange("https://huggingface.co/settings/tokens")}\n  3. Paste it here. It is not shown and not kept.\n`);
    const key = await secret("Hugging Face key");
    if (!key) return print("  No key: nothing was started."), 1;
    spin.start("Fetching the questions");
    got = await post({ do: "load", key }).finally(() => spin.stop());
  }
  const list = few ? got.questions.slice(0, few) : got.questions;
  const file = path.join(got.home, `result-${String(model).replace(/[^\w.-]+/g, "_")}.json`);
  let done = {};
  if (!again) try { done = JSON.parse(fs.readFileSync(file, "utf-8")).done ?? {}; } catch { /* the first time */ }
  const left = list.filter((q) => !done[q.id]);
  if (!left.length) print(`  All ${list.length} are answered already. ${dim("nabih gaia again: from the beginning")}`);
  else print(`  ${left.length < list.length ? `${list.length - left.length} are answered already, it goes on. ` : ""}${dim(`At most ${MINUTES} minutes for each. Esc or Ctrl+C stops; nabih gaia goes on from there. Leave the computer on.`)}\n`);
  await post({ do: "awake", on: true });
  try {
    for (const q of left) {
      const n = list.indexOf(q) + 1, from = Date.now();
      let steps = 0;
      await post({ do: "lay", id: q.id });
      spin.start(`${n}/${list.length}`);
      const r = await ask(call, model, n, q, (s) => (spin.text = `${n}/${list.length} · step ${++steps}: ${s}`), stop);
      const j = await post({ do: "judge", id: q.id, text: r.text });
      spin.stop();
      // A broken Ollama or key is no wrong answer: it stops here, and this question is asked again next time.
      if (r.problem && !/minutes$/.test(r.problem) && !j.said) return print(`  ${red("✖")} ${r.problem}\n  Stopped at question ${n}. Put it right, then type nabih gaia: it goes on.`), 1;
      done[q.id] = { ok: j.ok, said: j.said, truth: j.truth, ms: Date.now() - from, steps, ...(r.peeked ? { peeked: true } : {}), ...(r.problem ? { problem: r.problem } : {}) };
      fs.writeFileSync(`${file}.part`, JSON.stringify({ model, done }));
      fs.renameSync(`${file}.part`, file);
      print(`  ${String(n).padStart(2)}  ${j.ok ? green("✓ right") : red("✗ wrong")}  ${dim(`${time(Date.now() - from)}, ${steps} steps`)}  ${j.said || dim(r.problem || "no answer")}${j.ok ? "" : dim(`  (right: ${j.truth})`)}`);
    }
  } catch (e) {
    if (!stop.aborted) throw e;
  } finally {
    spin.stop();
    await post({ do: "awake", on: false }).catch(() => {});
  }
  const all = list.map((q) => done[q.id]).filter(Boolean), good = all.filter((x) => x.ok).length, peeked = all.filter((x) => x.peeked).length;
  if (!all.length) return 1;
  const average = all.reduce((s, x) => s + x.ms, 0) / all.length;
  print(`\n  ${bold(`${good} of ${all.length} right (${((100 * good) / all.length).toFixed(1)} %)`)} · ${time(average)} for a question on average`);
  if (all.length < got.questions.length) print(`  ${dim(`${got.questions.length - all.length} questions are left: nabih gaia goes on.`)}`);
  else print(`  ${dim("For comparison, as Atomic Agent published it (Qwen 3.6 35B on a Mac, one run): Atomic Agent 37 of 53, 217 s; Hermes 31 of 53, 351 s.\n  Another computer and another model give other times and other scores.")}`);
  if (peeked) print(`  ${dim(`In ${peeked} of them a page about this test itself came up: those may have shown the answer.`)}`);
  print(`  ${dim(`Every answer: ${path.resolve(file)}`)}`);
  return stop.aborted ? 1 : 0;
}
