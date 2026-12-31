/** Stand-in for Ollama, for the test of "nabih" on Windows: asks for the tool calls of the file given, then answers. */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";

const plan = process.argv[2];
const blobs = new Set();
const added = [];
http.createServer(async (req, res) => {
  const blob = /^\/api\/blobs\/(sha256:\w+)$/.exec(req.url)?.[1];
  if (blob) {
    if (req.method === "HEAD") return res.writeHead(blobs.has(blob) ? 200 : 404).end();
    const hash = crypto.createHash("sha256");
    for await (const c of req) hash.update(c);
    if (`sha256:${hash.digest("hex")}` !== blob) return res.writeHead(400).end(JSON.stringify({ error: "digest mismatch" }));
    blobs.add(blob);
    return res.writeHead(201).end();
  }
  let body = "";
  for await (const c of req) body += c;
  if (req.url === "/api/tags") return res.end(JSON.stringify({ models: [{ name: "qwen3.6:35b-a3b", size: 1, details: {} }, ...added.map((name) => ({ name, size: 1, details: {} }))] }));
  if (req.url === "/api/create") {
    const { model, files } = JSON.parse(body);
    if (!Object.values(files).every((d) => blobs.has(d))) return res.writeHead(400).end(JSON.stringify({ error: "blob not found" }));
    added.push(model);
    return res.end('{"status":"parsing GGUF"}\n{"status":"success"}\n');
  }
  if (req.url === "/api/show" && /:gguf$/.test(JSON.parse(body).model) && !added.includes(JSON.parse(body).model)) return res.writeHead(404).end(JSON.stringify({ error: "model not found" }));
  if (req.url === "/api/show") return res.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (req.url !== "/api/chat") return res.end("{}");
  const { calls } = JSON.parse(fs.readFileSync(plan, "utf-8").replace(/^\uFEFF/, ""));
  // Only the tools of this request: what was done earlier in the conversation comes back with it.
  const { messages } = JSON.parse(body);
  const asked = messages.findLastIndex((m) => m.role === "user" && !/^\((Automatic|You can|The |Now |No more)/.test(m.content));
  const done = messages.slice(asked + 1).filter((m) => m.role === "tool").length;
  const message = done < calls.length ? { content: "", tool_calls: [{ function: calls[done] }] } : { content: "Finished: تم" };
  res.write(`${JSON.stringify({ message })}\n`);
  // The last words are there a moment before the end: what is typed meanwhile must not be lost.
  await new Promise((r) => setTimeout(r, 300));
  res.end(`${JSON.stringify({ message: {}, done: true })}\n`);
}).listen(Number(process.env.PORT ?? 11499), "127.0.0.1");
