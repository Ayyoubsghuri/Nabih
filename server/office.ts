/** The helper of an Office program (data/apps/excel.ps1, word.ps1): one that stays, else started for the one request. And what both share. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, WORK } from "./config.ts";
import { runProgram, smallEnv } from "./toolkit.ts";
import { Hand } from "./windows.ts";

export function officeHand<A extends object, R>(script: string, program: string) {
  let helper: Hand | undefined, turn: Promise<unknown> = Promise.resolve();
  const ask = async (a: A, signal?: AbortSignal): Promise<R[]> => {
    const exe = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(DATA_DIR, "apps", script)];
    // One helper that stays: a request takes several looks and steps, and each start would cost a second or more.
    if (!helper) process.once("exit", () => helper?.end());
    helper ??= new Hand(exe, args);
    const mine = turn.then(() => helper!.ask(JSON.stringify(a), signal));
    turn = mine.catch(() => {});
    const told = await mine;
    if (told !== null) return [JSON.parse(told).results].flat();
    // It cannot stay on this computer: started for this one request.
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nabih-xl-")), "steps.json");
    fs.writeFileSync(file, JSON.stringify(a));
    try {
      const r = await runProgram(exe, args, { cwd: WORK, env: smallEnv({ NABIH_STEPS_FILE: file }), seconds: 180, signal });
      try { return [JSON.parse(r.out.slice(r.out.indexOf("{"))).results].flat(); } catch { throw new Error(r.why || (r.err || r.out || `${program} did not answer`).trim().split("\n")[0].slice(0, 400)); }
    } finally { fs.rmSync(path.dirname(file), { recursive: true, force: true }); }
  };
  return { ask, busy: () => Boolean(helper?.busy) };
}

/** Where windows are, when they are side by side: "the file on the left". */
export function sides(lefts: Array<number | undefined>) {
  const all = lefts.filter((x): x is number => typeof x === "number"), low = Math.min(...all), high = Math.max(...all);
  return (x?: number) => (typeof x !== "number" || high - low < 100 ? "" : x - low < 40 ? ", on the LEFT of the screen" : high - x < 40 ? ", on the RIGHT of the screen" : ", in the middle of the screen");
}
/** Saved or closed only for who asks for it. */
export const SAVE = /\b(save|saving|enregistre[rz]?|sauvegarde[rz]?)\b|(?<!\p{L})و?(?:احفظ|حفظ|سجل|سجّل)(?!\p{L})/iu;
export const CLOSE = /\b(close|closing|ferme[rz]?)\b|(?<!\p{L})و?(?:أغلق|اغلق|إغلاق|سد)(?!\p{L})/iu;
/** The copy of a file as it was: work/before Nabih/name date.ext */
export function keptAs(file: string, ext: string): string {
  const dir = path.join(WORK, "before Nabih"), at = new Date(), two = (n: number) => String(n).padStart(2, "0");
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, `${path.parse(file).name.replace(/[<>:"/\\|?*]/g, " ")} ${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}h${two(at.getMinutes())}m${two(at.getSeconds())}${ext}`);
}
