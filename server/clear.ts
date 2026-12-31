/**
 * "Start over": what Nabih remembers is removed (conversations are in the window, the rest is here). The user's files, the keys and
 * the engines that took long to download stay, unless the user ticks them. Files go to the recycle bin, never straight away.
 */
import { phoneClear } from "./phone/phone.ts";
import fs from "fs";
import path from "path";
import { CLI, OUT, STATE, UPLOADS, WORK, ensureWorkDirs } from "./config.ts";
import { closeAutomation } from "./automate.ts";
import { closeBrowser } from "./browser.ts";
import { forgetAutomations } from "./automation.ts";
import { schedule_task } from "./extras.ts";
import { forgetKept } from "./kept.ts";
import { savedKeys, saveKey } from "./keys.ts";
import { skills } from "./control.ts";
import { MY_TOOLS, listMine } from "./mine.ts";
import { forgetNews } from "./news.ts";
import { closeMeaning } from "./meaning.ts";
import { mailAddresses, removeMail } from "./mail.ts";
import { removeKey } from "./providers.ts";
import { electron } from "./render.ts";
import { HOME } from "./toolkit.ts";

/** In the state folder, what is not a memory: engines downloaded, the choice of graphics card, the connections to services. */
const ENGINES = ["models", "docling", "apps"], KEEP = [...ENGINES, "speech-gpu.json", "scan-off", "scan-best", "net-search-off", "mcp.json", "my-tools.json", "skills"];
const local = process.platform === "win32" && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Nabih") : "";
const engines = () => [...ENGINES.map((x) => path.join(STATE, x)), ...(local ? [path.join(local, "docling"), path.join(local, "apps")] : [])].filter((p) => fs.existsSync(p));
const inside = (dir: string) => { try { return fs.readdirSync(dir).map((f) => path.join(dir, f)); } catch { return []; } };
const files = () => [...new Set([...inside(UPLOADS), ...inside(OUT)])];

function sizeOf(list: string[]) {
  let [n, bytes] = [0, 0];
  const go = (p: string) => {
    try {
      const s = fs.lstatSync(p);
      if (s.isDirectory()) return void inside(p).forEach(go);
      n++;
      bytes += s.size;
    } catch { /* gone meanwhile */ }
  };
  list.forEach(go);
  return { n, bytes };
}
export const whatThereIs = () => ({ files: sizeOf(files()), engines: sizeOf(engines()), tools: { n: listMine().tools.length + skills().length, bytes: 0 } });

export async function clearAll(o: { files?: boolean; keys?: boolean; engines?: boolean; tools?: boolean }): Promise<{ left: string[] }> {
  if (CLI) throw new Error("this is done in the settings of the Nabih window");
  const left: string[] = [];
  const attempt = async (what: string, f: () => unknown) => {
    try {
      await f();
    } catch (e: any) {
      left.push(`${what}: ${String(e?.message ?? e).slice(0, 160)}`);
    }
  };
  const gone = (p: string) => attempt(path.basename(p), () => fs.promises.rm(p, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 }));
  // Windows holds the requests at a given time: they are taken from it before their files go.
  let planned = false;
  await attempt("scheduled requests", async () => {
    if (/^Nothing/.test((await schedule_task({ action: "list" })).text)) return;
    const r = await schedule_task({ action: "delete", id: "all" });
    if (/^ERROR/.test(r.text)) (planned = true), left.push(r.text.replace(/^ERROR: /, "scheduled requests: "));
  });
  const e = await electron();
  await attempt("sign-ins of the built-in browser", async () => {
    await closeBrowser();
    const s = e?.session.fromPartition("persist:nabih-browser");
    await s?.clearStorageData();
    await s?.clearCache();
  });
  await attempt("the browser of the automations", closeAutomation);
  await gone(path.join(HOME, "automation-profile"));
  await attempt("automations", forgetAutomations);
  closeMeaning();
  for (const p of inside(STATE)) if (!KEEP.includes(path.basename(p)) && !(planned && path.basename(p) === "schedule")) await gone(p);
  await attempt("the phones", phoneClear);
  for (const m of mailAddresses()) await attempt(`the mailbox ${m}`, () => removeMail(m));
  forgetNews();
  forgetKept();
  if (o.engines) for (const p of engines()) await gone(p);
  if (o.keys) {
    for (const id of ["claude", "openai", "xai"] as const) await attempt(`key of ${id}`, () => removeKey(id));
    for (const k of savedKeys()) await attempt(k, () => saveKey(k as `app:${string}`, null));
    await gone(path.join(STATE, "mcp.json"));
  }
  if (o.tools) {
    await gone(path.join(STATE, "skills"));
    const own = inside(MY_TOOLS);
    if (e) for (const p of own) await attempt(path.basename(p), () => e.shell.trashItem(p));
    else if (own.length) left.push("my tools: there is no recycle bin here, they were not removed");
    await gone(path.join(STATE, "my-tools.json"));
  }
  if (o.files) {
    if (e) for (const p of files()) await attempt(path.basename(p), () => e.shell.trashItem(p));
    else left.push("files: there is no recycle bin here, they were not removed");
  }
  ensureWorkDirs();
  return { left };
}

/** Files made in the conversations, deleted by the user in the window: to the recycle bin. Only those of the work folder, never what Nabih itself needs. */
export async function trashMade(paths: string[]): Promise<{ gone: string[]; left: Array<{ path: string; why: string }> }> {
  const gone: string[] = [], left: Array<{ path: string; why: string }> = [], e = await electron();
  const root = fs.realpathSync(WORK);
  for (const p of paths) {
    try {
      const full = path.resolve(WORK, p);
      if (!fs.existsSync(full)) { gone.push(p); continue; }
      const real = fs.realpathSync(full), from = path.relative(root, real), top = from.split(path.sep)[0];
      if (!from || from.startsWith("..") || path.isAbsolute(from) || top.startsWith(".") || top === "apps" || !fs.statSync(real).isFile()) { left.push({ path: p, why: "it is not in the folder of Nabih" }); continue; }
      if (!e) { left.push({ path: p, why: "there is no recycle bin here" }); continue; }
      await e.shell.trashItem(real);
      gone.push(p);
    } catch {
      left.push({ path: p, why: "it is open in another program" });
    }
  }
  return { gone, left };
}
