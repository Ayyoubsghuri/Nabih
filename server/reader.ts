/**
 * Reads documents in a separate process: a damaged or gigantic file can then only stop this reader, never Nabih.
 * build/reader.mjs is this file as the process; from source without a build, the reading is done here directly.
 */
import { withoutKeys } from "./keys.ts";
import { ChildProcess, fork } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { Worker } from "worker_threads";
import { read_document, read_excel } from "./files.ts";
import { pdfInfo } from "./pdfText.ts";
import { outlineOne, piecesOne, searchOne } from "./search.ts";
import { inRoom, whole } from "./room.ts";
import { readFor, reads } from "./docling.ts";

const JOBS: Record<string, (a: any) => unknown> = { read_document, read_excel, search: searchOne, outline: outlineOne, pieces: piecesOne, pdf_info: pdfInfo };
const FILE = "reader.mjs";
const here = fileURLToPath(import.meta.url);

let child: ChildProcess | null = null;
let idle: NodeJS.Timeout | undefined;
let next = 0;
const waiting = new Map<number, (r: { ok?: unknown; error?: string; why?: string }) => void>();

function reader(file: string): ChildProcess {
  if (child) return child;
  const p = fork(file, [], { execArgv: ["--max-old-space-size=3000"], env: { ...withoutKeys(), ELECTRON_RUN_AS_NODE: "1", NABIH_READER: "1" }, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true } as any);
  child = p;
  const end = (code?: unknown, signal?: unknown) => {
    if (child !== p) return;
    child = null;
    const all = [...waiting.values()];
    waiting.clear();
    for (const f of all) f({ error: "stopped", why: String(signal || (code instanceof Error ? code.message : code) || "") });
  };
  p.on("message", (m: any) => {
    const f = waiting.get(m.id);
    waiting.delete(m.id);
    f?.(m);
  });
  p.on("exit", end);
  p.on("error", end);
  p.unref();
  (p.channel as any)?.unref?.();
  return p;
}

/** Runs one reading; throws a clear error when the file cannot be read or takes too long. */
export async function readApart<T>(job: string, args: Record<string, unknown>, ms = 90_000): Promise<T> {
  const file = path.join(process.env.NABIH_ROOT || process.cwd(), "build", FILE);
  if (process.env.NABIH_READER || !/server\.mjs$/.test(here) || !fs.existsSync(file)) return (await JOBS[job](args)) as T;
  clearTimeout(idle);
  const p = reader(file);
  const id = ++next;
  const r = await new Promise<{ ok?: unknown; error?: string; why?: string }>((done) => {
    const t = setTimeout(() => {
      waiting.delete(id);
      done({ error: "slow" });
      p.kill("SIGKILL");
    }, ms);
    waiting.set(id, (x) => {
      clearTimeout(t);
      done(x);
    });
    p.send({ id, job, args, whole: whole(), reads: reads() }, (err) => {
      if (err) waiting.get(id)?.({ error: "stopped" });
    });
  });
  if (!waiting.size) (idle = setTimeout(() => child?.kill(), 120_000)).unref();
  if (r.error === "slow" || r.error === "stopped") throw new Error(`${args.path} could not be read: it is too big or damaged${r.error === "slow" ? ` (more than ${Math.round(ms / 1000)} s)` : r.why ? ` (the reader stopped: ${r.why})` : ""}. The other files are not affected.`);
  if (r.error) throw new Error(r.error);
  return r.ok as T;
}

if (process.env.NABIH_READER && process.send) {
  process.on("message", async (m: any) => {
    try {
      process.send!({ id: m.id, ok: await readFor.run(String(m.reads ?? ""), () => inRoom(m.whole === true, () => JOBS[m.job](m.args))) });
    } catch (err: any) {
      process.send!({ id: m.id, error: String(err?.message ?? err) });
    }
  });
  process.on("disconnect", () => process.exit(0));
  // Also when it is busy with an endless file at that moment.
  new Worker(`setInterval(() => { try { process.kill(${process.ppid}, 0); } catch (e) { if (e.code !== "EPERM") process.kill(${process.pid}, "SIGKILL"); } }, 2000)`, { eval: true }).unref();
}
