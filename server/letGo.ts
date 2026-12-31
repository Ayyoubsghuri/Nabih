/** The memory the models of this computer take: given back when Nabih is closed, when the user asks, and sooner when little is left. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { OLLAMA_HOST } from "./config.ts";
import { heldByLlama, llamaBusy, stopLlama, used } from "./llama.ts";

const here = () => /^https?:\/\/(127\.|localhost|\[::1\])/i.test(OLLAMA_HOST);
const LIVE = path.join(os.tmpdir(), "nabih-on"), mine = path.join(LIVE, String(process.pid));
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e.code === "EPERM"; } };
/** Another Nabih that is open (the window and cmd can be at the same time): it may need the same model. */
function others(): boolean {
  let more = false;
  try { for (const f of fs.readdirSync(LIVE)) if (f !== String(process.pid)) { if (alive(Number(f))) more = true; else fs.rmSync(path.join(LIVE, f), { force: true }); } } catch { /* none */ }
  return more;
}
const held = async (): Promise<string[] | null> => fetch(`${OLLAMA_HOST}/api/ps`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).then((x: any) => (x.models ?? []).map((m: any) => String(m.name ?? m.model)), () => null);

/** Only the models Nabih itself loaded: one that another program uses stays. Asked for by name, so one that is still loading is let go too. */
export async function freeMemory(): Promise<{ freed: string[] }> {
  const llama = heldByLlama()?.name, names = here() ? [...used] : [];
  await Promise.all([stopLlama(llamaBusy() ? 500 : undefined), ...names.map((model) => fetch(`${OLLAMA_HOST}/api/generate`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(2500) }).then((r) => r.text()).catch(() => ""))]);
  used.clear();
  return { freed: [...new Set([...(llama ? [llama] : []), ...names])] };
}
/** Nabih is being closed. An Ollama that Nabih started itself is closed too, unless something else works with it. */
export async function letGo(): Promise<void> {
  fs.rmSync(mine, { force: true });
  if (others()) return stopLlama(500);
  await freeMemory();
  const pid = (globalThis as any).nabihOllama as number | undefined;
  if (!pid || !here()) return;
  for (const t = Date.now() + 1500; Date.now() < t; await new Promise((ok) => setTimeout(ok, 100))) {
    const left = await held();
    if (left === null || left.length) continue;
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"], { windowsHide: true, stdio: "ignore", timeout: 3000 });
    else try { process.kill(pid); } catch { /* gone */ }
    return;
  }
}

/** Less than this part of the memory of the computer is left: the model does not wait its 30 minutes, only 5. */
const TIGHT = 0.15, SOON = 5 * 60_000;
export const tooLong = (idle: number, free: number, all: number) => idle > SOON && free / all < TIGHT;
export function watchMemory(): void {
  try { fs.mkdirSync(LIVE, { recursive: true }); others(); fs.writeFileSync(mine, ""); } catch { /* without it */ }
  setInterval(() => { if (used.size && !llamaBusy() && tooLong(Date.now() - used.at, os.freemem(), os.totalmem())) void freeMemory(); }, 60_000).unref();
}
