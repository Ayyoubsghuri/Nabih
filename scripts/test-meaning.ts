/** npx tsx scripts/test-meaning.ts: finding by meaning. With an Ollama that has qwen3-embedding:0.6b (OLLAMA_HOST_URL) for true, else with a stand-in. */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
let calls = 0;
if (!process.env.OLLAMA_HOST_URL) {
  // Words of the same subject give the same numbers.
  const subjects = [/leak|pipe|water|repair|plumb/i, /rent|pay|price|euro/i, /cat|dog|animal/i, /تسرب|أنبوب|إصلاح/];
  const srv = http.createServer((q, s) => { let b = ""; q.on("data", (c) => (b += c)).on("end", () => {
    if (q.url === "/api/tags") return s.end(JSON.stringify({ models: [{ name: "qwen3-embedding:0.6b" }] }));
    calls++;
    s.end(JSON.stringify({ embeddings: JSON.parse(b).input.map((t: string) => { const v = Array(1024).fill(0.001); subjects.forEach((r, i) => { if (r.test(t.split("Query:").at(-1)!)) v[i] = 1; }); return v; }) }));
  }); }).listen(0, "127.0.0.1");
  await new Promise((r) => srv.once("listening", r));
  process.env.OLLAMA_HOST_URL = `http://127.0.0.1:${(srv.address() as any).port}`;
}
const { WORK, STATE } = await import("../server/config.ts"), { search_files } = await import("../server/search.ts"), { closeMeaning, meaningReady } = await import("../server/meaning.ts");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
const D = path.join(WORK, `zz-meaning-${process.pid}`), folder = path.basename(D), put = (n: string, t: string) => fs.writeFileSync(path.join(D, n), t);
const mine = ["", "-wal", "-shm"].map((x) => path.join(STATE, `meaning.db${x}`)), before = fs.existsSync(mine[0]);
fs.mkdirSync(D, { recursive: true });
put("contract.txt", ["Article 4", "The monthly rent is 400 euros, paid before the fifth day.", ...Array(12).fill("The parties sign two copies of this document in the town hall of the city."), "The owner repairs the plumbing at their own cost within ten days."].join("\n"));
put("pets.txt", "Dogs must stay on a lead in the garden.\nA cat may stay in the flat.");
put("عقد.txt", "يتحمل المالك مصاريف إصلاح الأنابيب في حالة تسرب الماء.");
is("the small model is there", await meaningReady());
const go = (query: string, x: object = {}) => search_files({ query, folder, ...x }).then((r) => r.text), T = Date.now();
let t = await go("who fixes a water leak?");
console.log(t.slice(0, 900), `\n${Date.now() - T} ms`);
is("not written: the passage that says it, first or second", /NOT written/.test(t) && /Close in MEANING/.test(t) && /plumbing|تسرب/.test(t.split("MEANING")[1].split("\n").slice(1, 3).join()) , t);
const n = calls; t = await go("animals allowed at home", { meaning: true });
is("asked by meaning: another subject", /by meaning/.test(t) && /pets\.txt/.test(t.split("\n")[2] ?? ""), t);
is("the files are not read again", calls === n + 1 || !n, [n, calls]);
is("written: found as before, without the small model", /found: 1 line/.test(await go("fifth day")));
is("a number is written or it is not", !/MEANING/.test(await go("AB-99812")));
put("pets.txt", "Smoking is forbidden."); t = await go("animals allowed at home", { meaning: true });
is("a changed file is read again, a deleted one is gone", !/cat may/.test(t), t);
is("another folder is not mixed in", !/plumbing/.test(await go("who fixes a water leak?", { folder: undefined, path: `${folder}/pets.txt`, meaning: true })));
closeMeaning();
if (!before) for (const f of mine) fs.rmSync(f, { force: true });
fs.rmSync(D, { recursive: true, force: true });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
