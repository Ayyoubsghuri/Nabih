/** Big files downloaded once: a cut connection goes on from where it stopped, and every file is checked. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const PIECE = Number(process.env.NABIH_PIECE) || 32_000_000;
export interface Wanted { url: string; name: string; size: number; sha256: string }

export async function sha256(file: string) {
  const h = crypto.createHash("sha256");
  for await (const c of fs.createReadStream(file, { highWaterMark: 1 << 20 })) h.update(c as Buffer);
  return h.digest("hex");
}

/** onPercent: how much of all the files is there. what: "the Darija speech model", for the messages. */
export async function fetchFiles(files: Wanted[], dir: string, what: string, onPercent: (pct: number) => void, onCheck: () => void = () => {}) {
  fs.mkdirSync(dir, { recursive: true });
  const missing = files.filter((f) => fs.statSync(path.join(dir, f.name), { throwIfNoEntry: false })?.size !== f.size);
  if (!missing.length) return;
  const total = files.reduce((s, f) => s + f.size, 0);
  let done = total - missing.reduce((s, f) => s + f.size, 0);
  const tell = () => onPercent(Math.floor((100 * done) / total));
  for (const f of missing) {
    const file = path.join(dir, f.name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const part = `${file}.part`;
    let have = fs.statSync(part, { throwIfNoEntry: false })?.size ?? 0;
    if (have > f.size) (fs.rmSync(part), (have = 0));
    done += have;
    tell();
    // Some networks and sites never start to send a file of 1 GB: it is then asked for in pieces.
    let pieces = false;
    for (let tries = 0; have < f.size; tries++) {
      try {
        const stall = new AbortController();
        let timer = setTimeout(() => stall.abort(), 30_000);
        const r = await fetch(f.url, { signal: stall.signal, headers: have || pieces ? { Range: `bytes=${have}-${pieces ? Math.min(f.size, have + PIECE) - 1 : ""}` } : {} });
        if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        if (have && r.status !== 206) {
          fs.rmSync(part, { force: true });
          done -= have;
          have = 0;
        }
        const out = fs.openSync(part, "a");
        try {
          for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
            clearTimeout(timer);
            timer = setTimeout(() => stall.abort(), 30_000);
            fs.writeSync(out, chunk);
            have += chunk.length;
            done += chunk.length;
            tries = 0;
            tell();
          }
        } finally {
          clearTimeout(timer);
          fs.closeSync(out);
        }
      } catch (e: any) {
        if (e?.code === "ENOSPC") throw new Error(`there is not enough free disk space for ${what} (${(total / 1e9).toFixed(1)} GB)`);
        // A site that does not answer for some minutes comes back; without internet the user is told at once.
        const slow = e?.name === "AbortError" || /^HTTP (429|5\d\d)$/.test(e?.message ?? "");
        if (e?.name === "AbortError") pieces = true;
        if (tries >= (slow ? 8 : 3)) throw new Error(`${what} could not be downloaded (internet is needed the first time only). Try again: it goes on from where it stopped. [${e?.cause?.message ?? e?.message ?? e}]`);
        await new Promise((ok) => setTimeout(ok, slow ? Math.min(30_000, 2000 * 2 ** tries) : 1500 * (tries + 1)));
      }
    }
    onCheck();
    if ((await sha256(part)) !== f.sha256) {
      fs.rmSync(part, { force: true });
      throw new Error(`${what}: the downloaded file is damaged; try again`);
    }
    fs.renameSync(part, file);
  }
}
