/** Stand-ins for the APIs of Claude, ChatGPT and Grok, for tests without a key: they refuse what the real ones refuse, ask for the tool calls of the file given, then answer. */
import fs from "node:fs";
import http from "node:http";
import Ajv from "ajv/dist/2020.js";

const calls = JSON.parse(fs.readFileSync(process.argv[2], "utf-8").replace(/^\uFEFF/, "")).calls;
const PORT = Number(process.env.PORT ?? 11497);
const ajv = new Ajv({ strict: false, validateFormats: false });
const KEYS = { claude: "sk-ant-test-0123456789", openai: "sk-test-openai-0123456789", xai: "xai-test-0123456789" };
const seen = [];
const need = (ok, why) => { if (!ok) throw Object.assign(new Error(why), { status: 400 }); };
const schemaOk = (s, name) => {
  need(s?.type === "object" && !s.oneOf && !s.anyOf && !s.allOf, `tools.${name}: input_schema must be an object`);
  try { ajv.compile(s); } catch (e) { need(false, `tools.${name}: JSON schema is invalid: ${e.message}`); }
};
const plan = '{"decision":"proceed","intent":"test","constraints":[],"missing":[],"steps":[],"stop":"done"}';
const wantsJson = (t) => /follows this JSON schema/.test(t);
const words = (t) => (wantsJson(t) ? (/verdict/.test(t) ? '```json\n{"verdict":"pass","checks":[],"fixes":[]}\n```' : `Here it is: ${plan}`) : "Finished: تم");

function claude(b, req) {
  need(!("temperature" in b || "top_p" in b || "top_k" in b), "sampling parameters are not supported");
  need(b.max_tokens > 0, "max_tokens: Field required");
  need(b.thinking?.type === "adaptive", "thinking");
  need(["low", "medium", "high"].includes(b.output_config?.effort), "effort");
  need(req.headers["anthropic-version"], "anthropic-version: header is required");
  const betas = String(req.headers["anthropic-beta"] ?? "");
  need(!b.fallbacks || betas.includes("server-side-fallback-2026-07-01"), "fallbacks: Extra inputs are not permitted");
  need(!b.thinking.block_binding || betas.includes("thinking-binding-controls-2026-08-01"), "block_binding: Extra inputs are not permitted");
  need(!b.tool_choice || b.tools?.length, "tool_choice may only be specified while providing tools");
  need((JSON.stringify(b).match(/"cache_control":/g) ?? []).length <= 4, "A maximum of 4 blocks with cache_control may be provided");
  if (Array.isArray(b.system)) for (const x of b.system) need(x.type === "text" && x.text.trim(), "system: text content blocks must be non-empty");
  for (const t of b.tools ?? []) need(/^[a-zA-Z0-9_-]{1,64}$/.test(t.name), "tool name"), schemaOk(t.input_schema, t.name), need(!(t.defer_loading && t.cache_control), `tools.${t.name}: cache_control cannot be set on a tool with defer_loading`);
  need(!b.tools?.length || b.tools.some((t) => !t.defer_loading), "At least one tool must have defer_loading=false");
  need(b.messages[0].role === "user" && b.messages.at(-1).role === "user", "the conversation must end with a user message");
  b.messages.forEach((m, i) => {
    const c = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    need(c.length, `messages.${i}: content must not be empty`);
    for (const x of c) need(x.type !== "text" || x.text.trim(), `messages.${i}: text content blocks must be non-empty`);
    const uses = c.filter((x) => x.type === "tool_use").map((x) => x.id), next = b.messages[i + 1]?.content ?? [];
    if (uses.length) {
      need(b.tools?.length, "tools: required with tool_use blocks");
      need(uses.every((id, k) => next[k]?.type === "tool_result" && uses.includes(next[k].tool_use_id)), `messages.${i}: tool_use ids were found without tool_result blocks immediately after`);
    }
    for (const x of c) if (x.type === "tool_result") need(b.messages[i - 1]?.content.some((u) => u.type === "tool_use" && u.id === x.tool_use_id), `messages.${i}: unexpected tool_use_id`);
    for (const x of c) if (x.type === "tool_result" && Array.isArray(x.content)) for (const y of x.content) need(y.type !== "tool_reference" || b.tools?.some((t) => t.name === y.tool_name), `messages.${i}: Tool reference '${y.tool_name}' not found in available tools`);
    for (const x of c) if (x.type === "thinking") need(x.signature === "sig", "Invalid signature in thinking block");
  });
  const flat = JSON.stringify(b.messages), last = b.messages.at(-1).content, text = typeof last === "string" ? last : last.filter((x) => x.type === "text").map((x) => x.text).join("\n");
  const done = b.messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((x) => x.type === "tool_result").length;
  return { text, done, call: b.tools?.length && b.tool_choice?.type !== "none" && !wantsJson(text), replay: /"type":"thinking"/.test(flat), image: /"type":"image"/.test(flat) };
}
function responses(b, who) {
  need(b.store === false, "store");
  if (who === "xai") need(!b.reasoning?.summary, "Argument not supported: reasoning.summary");
  need(!b.instructions, "instructions is not supported");
  need((b.tools?.length ?? 0) <= 128, "Invalid 'tools': array too long. Expected an array with maximum length 128");
  for (const t of b.tools ?? []) need(t.type === "function" && t.strict === false, "tools"), schemaOk(t.parameters, t.name);
  const open = new Set();
  let text = "", done = 0, replay = false;
  for (const [i, x] of b.input.entries()) {
    if (x.type === "function_call") need(x.call_id && typeof x.arguments === "string" && !x.id, `input[${i}]: function_call`), open.add(x.call_id);
    else if (x.type === "function_call_output") need(open.delete(x.call_id), `No tool call found for function call output with call_id ${x.call_id}`), done++;
    else if (x.type === "reasoning") need(x.encrypted_content === "closed" && Array.isArray(x.summary), "reasoning"), (replay = true);
    else {
      need(["system", "user", "assistant"].includes(x.role) && x.content.length, `input[${i}]: message`);
      if (x.role === "user") text = typeof x.content === "string" ? x.content : x.content.filter((c) => c.type === "input_text").map((c) => c.text).join("\n");
    }
  }
  need(!open.size, "No tool output found for function call");
  return { text, done, call: b.tools?.length && b.tool_choice !== "none" && !wantsJson(text), replay, image: /"input_image"/.test(JSON.stringify(b.input)) };
}
const MODELS = {
  claude: { data: [["claude-haiku-5-5", "Claude Haiku 5.5"], ["claude-opus-5-6", "Claude Opus 5.6"], ["claude-sonnet-5-6", "Claude Sonnet 5.6"]].map(([id, display_name]) => ({ type: "model", id, display_name, created_at: "2026-10-01T00:00:00Z", lifecycle: "active", max_input_tokens: 1e6, max_tokens: 128000, capabilities: { image_input: { supported: true }, thinking: { supported: true, types: { adaptive: { supported: true }, enabled: { supported: false } } }, effort: { supported: true } } })), has_more: false, first_id: null, last_id: null },
  openai: { data: [["gpt-test-mini", 9], ["gpt-test", 8], ["gpt-test-2026-01-31", 7], ["gpt-image-1", 6], ["gpt-3.5-turbo", 1], ["text-embedding-3-large", 5], ["gpt-old", 2]].map(([id, created]) => ({ id, created, object: "model" })) },
  xai: { models: [{ id: "grok-test", created: 5, input_modalities: ["text", "image"], context_length: 500000 }] },
};
http.createServer(async (req, res) => {
  const [, who, route] = /^\/(claude|openai|xai)(\/.*)$/.exec(req.url.split("?")[0]) ?? [];
  if (req.url === "/seen") return res.end(JSON.stringify(seen));
  if (!who) return res.writeHead(404).end("{}");
  const fail = (status, message, type = "invalid_request_error") => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(who === "claude" ? { type: "error", error: { type, message } } : who === "xai" ? { code: type, error: message } : { error: { message, type, code: type } }));
  const key = String(req.headers.authorization ?? "").replace("Bearer ", "");
  if (key !== KEYS[who]) return who === "xai" ? fail(400, `Incorrect API key provided: ${key}`) : fail(401, `Incorrect API key provided: ${key}`, who === "claude" ? "authentication_error" : "invalid_api_key");
  if (/models$/.test(route)) return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(MODELS[who]));
  const parts = [];
  for await (const c of req) parts.push(c);
  const raw = Buffer.concat(parts).toString("utf-8");
  const b = JSON.parse(raw);
  const special = /TEST:(\w+)/.exec(raw)?.[1];
  if (special === "credit") return fail(who === "openai" ? 429 : 400, "Your credit balance is too low", "insufficient_quota");
  if (special === "nomodel") return fail(404, "model: no-such-model", "not_found_error");
  if (special === "long" && raw.length > 60000) return fail(400, "prompt is too long: 210000 tokens > 200000 maximum");
  let s;
  try {
    s = who === "claude" ? claude(b, req) : responses(b, who);
  } catch (e) {
    seen.push({ who, refused: e.message });
    return fail(e.status ?? 500, e.message);
  }
  const { system, ...rest } = b;
  seen.push({ who, model: b.model, tools: b.tools?.length ?? 0, names: (b.tools ?? []).map((t) => t.name), choice: b.tool_choice, effort: b.output_config?.effort ?? b.reasoning?.effort, fallbacks: b.fallbacks, done: s.done, replay: s.replay, image: s.image, json: wantsJson(s.text), size: raw.length });
  res.writeHead(200, { "content-type": "text/event-stream" });
  const call = s.call && s.done < calls.length ? calls[s.done] : null;
  const say = (type, o) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...o })}\n\n`);
  if (who === "claude") {
    say("message_start", { message: { id: "m", type: "message", role: "assistant", model: b.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 200, cache_read_input_tokens: 9000, cache_creation_input_tokens: 800, output_tokens: 1 } } });
    say("content_block_start", { index: 0, content_block: { type: "thinking", thinking: "", signature: "" } });
    say("content_block_delta", { index: 0, delta: { type: "thinking_delta", thinking: "I look at it." } });
    say("content_block_delta", { index: 0, delta: { type: "signature_delta", signature: "sig" } });
    say("content_block_stop", { index: 0 });
    if (special === "refusal") {
      say("message_delta", { delta: { stop_reason: "refusal", stop_details: { type: "refusal", category: "cyber" }, stop_sequence: null }, usage: { output_tokens: 1 } });
      return say("message_stop", {}), res.end();
    }
    if (call) {
      const json = JSON.stringify(call.arguments);
      say("content_block_start", { index: 1, content_block: { type: "tool_use", id: `toolu_${s.done}`, name: call.name, input: {} } });
      for (let i = 0; i < json.length; i += 40) say("content_block_delta", { index: 1, delta: { type: "input_json_delta", partial_json: json.slice(i, i + 40) } });
    } else {
      say("content_block_start", { index: 1, content_block: { type: "text", text: "" } });
      for (const w of words(s.text).split(/(?<= )/)) say("content_block_delta", { index: 1, delta: { type: "text_delta", text: w } });
    }
    say("content_block_stop", { index: 1 });
    say("message_delta", { delta: { stop_reason: call ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 9 } });
    say("message_stop", {});
    return res.end();
  }
  const reasoning = { type: "reasoning", id: "rs_1", summary: [{ type: "summary_text", text: "I look at it." }], encrypted_content: "closed", status: "completed" };
  say("response.created", { response: {} });
  say("response.reasoning_summary_text.delta", { delta: "I look at it." });
  say("response.output_item.done", { output_index: 0, item: reasoning });
  if (special === "cut") return res.destroy();
  if (call) say("response.output_item.done", { output_index: 1, item: { type: "function_call", id: "fc_1", call_id: `c_${s.done}`, name: call.name, arguments: JSON.stringify(call.arguments), status: "completed" } });
  else {
    for (const w of words(s.text).split(/(?<= )/)) say("response.output_text.delta", { delta: w });
    say("response.output_item.done", { output_index: 1, item: { type: "message", id: "msg_1", role: "assistant", content: [{ type: "output_text", text: words(s.text) }] } });
  }
  say("response.completed", { response: { status: "completed", usage: { input_tokens: 10000, input_tokens_details: { cached_tokens: 9000 }, output_tokens: 9 } } });
  res.end();
}).listen(PORT, "127.0.0.1");
