/** npx tsx scripts/test-together.ts: searches asked for in one go run at the same time, their answers come back in order, and they do not mix in the one page. */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const box = fs.mkdtempSync(path.join(os.tmpdir(), "nabih together "));
process.env.NABIH_WORK_DIR = box;
process.env.NABIH_PHONE_FILE = path.join(box, "phone.json");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 1800)}`); if (!ok) bad++; };
let next: object[] = [], got: any[] = [];
const ollama = http.createServer(async (q, r) => {
  let b = "";
  for await (const c of q) b += c;
  if (q.url === "/api/tags") return void r.end(JSON.stringify({ models: [{ name: "fake:1b", size: 1, details: {} }] }));
  if (q.url === "/api/show") return void r.end(JSON.stringify({ capabilities: ["completion", "tools"], details: {} }));
  if (q.url !== "/api/chat") return void r.end("{}");
  const j = JSON.parse(b);
  if (!j.format) got.push(j);
  r.end(JSON.stringify({ message: j.format ? { content: "{}" } : next.shift() ?? { content: "Done." } }) + "\n" + JSON.stringify({ message: {}, done: true }) + "\n");
}).listen(0, "127.0.0.1");
await new Promise((r) => ollama.once("listening", r));
process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(ollama.address() as any).port}`;
/** The search of the web, slow: each one takes a second. */
const searched: Array<{ q: string; from: number; to: number }> = [], real = globalThis.fetch;
globalThis.fetch = (async (u: any, o: any) => {
  if (!/parallel\.ai/.test(String(u))) return real(u, o);
  const q = JSON.parse(o.body).params.arguments.objective as string, one = { q, from: Date.now(), to: 0 };
  searched.push(one);
  await new Promise((r) => setTimeout(r, 1000));
  one.to = Date.now();
  const text = `About ${q}: the number of ${q} is 4${q.length}. `.repeat(12);
  return new Response(JSON.stringify({ result: { content: [{ text: JSON.stringify({ results: [{ url: `https://${q.replace(/\W+/g, "-")}.invalid/`, title: q, excerpts: [text] }] }) }] } }));
}) as typeof fetch;
const { startServer } = await import("../server/app.ts");
const { alone } = await import("../server/browser.ts");
const { executeTool } = await import("../server/tools.ts");
const port = await startServer({ port: 0, production: true });
const call = (name: string, args: object) => ({ function: { name, arguments: args } });
const chat = async (content: string) => {
  got = []; searched.length = 0;
  return real(`http://127.0.0.1:${port}/api/chat`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: { model: "fake:1b", planFirst: false, reviewWork: false }, session: `t${Math.random()}`, messages: [{ role: "user", content }] }) }).then((x) => x.text());
};
try {
  const said: string[] = [];
  await Promise.all([1, 2].map((n) => alone(async () => { said.push(`in ${n}`); await alone(async () => { await new Promise((r) => setTimeout(r, 60)); }); said.push(`out ${n}`); })));
  is("one at a time in the page, and no waiting for itself", said.join() === "in 1,out 1,in 2,out 2", said);
  await alone(async () => { throw new Error("no"); }).catch(() => {});
  is("a page that fails holds up nobody", (await alone(async () => 5)) === 5);

  const three = ["olive trees Spain", "olive trees Italy", "olive trees Greece"];
  next = [{ content: "", tool_calls: three.map((query) => call("web_search", { query })) }, { content: "Here it is." }];
  const out = await chat("search the web: how many olive trees do Spain, Italy and Greece have");
  const mine = three.map((q) => searched.find((s) => s.q === q)), results = (got.at(-1)?.messages ?? []).filter((m: any) => m.role === "tool").map((m: any) => m.content as string);
  is("the three searches run at the same time", mine.every(Boolean) && Math.max(...mine.map((s) => s!.from)) < Math.min(...mine.map((s) => s!.to)), searched);
  is("their answers come back in the order they were asked, each its own", results.length >= 3 && three.every((q, i) => results.slice(-3)[i].includes(`the number of ${q}`) && three.every((x) => x === q || !results.slice(-3)[i].includes(`the number of ${x}`))), results.map((r: string) => r.slice(0, 200)));
  is("each has its own card", (out.match(/"type":"tool_result"/g) ?? []).length >= 3 && /Here it is/.test(out), out.slice(-600));

  next = [{ content: "", tool_calls: [call("web_search", { query: "rain Spain" }), call("web_search", { query: "rain Spain" })] }, { content: "Ok." }];
  await chat("search the web for the rain in Spain");
  const twice = searched.filter((s) => s.q === "rain Spain");
  is("the same search twice does not run beside itself", twice.length === 2 && twice[1].from >= twice[0].to, twice);

  // Each keeps its own line of news.
  const news: Record<string, string[]> = { a: [], b: [] };
  await Promise.all(["a", "b"].map((k) => executeTool("web_search", { query: `news ${k}` }, undefined, (s) => news[k].push(s))));
  is("what one says is not shown under the other", news.a.some((s) => /news-a/.test(s)) && news.b.some((s) => /news-b/.test(s)) && !news.a.some((s) => /news-b/.test(s)) && !news.b.some((s) => /news-a/.test(s)), news);
} catch (e: any) {
  is("no error", false, e?.stack ?? String(e));
}
console.log(bad ? `${bad} BAD` : "all right");
fs.rmSync(box, { recursive: true, force: true });
process.exit(bad ? 1 : 0);
