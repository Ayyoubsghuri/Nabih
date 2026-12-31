/** electron scripts/test-window.mjs: the window comes back when its page or the graphics process stops, and when nothing is drawn. */
import { BrowserWindow, app } from "electron";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { keepAlive } from "../electron/revive.mjs";

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
app.whenReady().then(async () => {
  let loads = 0, bad = 0, black = false;
  const is = (what, ok, saw = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${saw}`); if (!ok) bad++; };
  const server = http.createServer((q, r) => { if (q.url === "/") loads++; r.setHeader("content-type", "text/html"); r.end(black ? "<body style='background:#050506'>" : "<body style='background:#050506;color:#fff;font:60px sans-serif'>Nabih is here"); }).listen(0);
  await new Promise((ok) => server.once("listening", ok));
  const url = `http://localhost:${server.address().port}`, folder = fs.mkdtempSync(path.join(os.tmpdir(), "nabih window "));
  const win = new BrowserWindow({ width: 900, height: 600, backgroundColor: "#050506" });
  keepAlive(win, { url: () => url, folder });
  const until = async (n, s) => { for (const end = Date.now() + s * 1000; loads < n && Date.now() < end;) await wait(100); await wait(700); return loads; };
  const words = () => win.webContents.executeJavaScript("document.body.innerText").catch(() => "");
  try {
    await win.loadURL(url);
    await wait(1500);
    win.emit("focus");
    await wait(2500);
    is("a page that is drawn is left alone", loads === 1, loads);
    win.webContents.forcefullyCrashRenderer();
    is("its process stopped: shown again", (await until(2, 10)) === 2 && /here/.test(await words()), loads);
    const gpu = app.getAppMetrics().find((m) => m.type === "GPU");
    if (gpu) {
      process.kill(gpu.pid, "SIGKILL");
      await wait(7000);
      is("the graphics process stopped: the page is there", /here/.test(await words()) && !win.webContents.isCrashed(), `${loads} loads`);
    } else console.log("no graphics process here");
    const before = loads;
    black = true;
    await win.webContents.executeJavaScript("document.body.innerHTML=''; document.body.style.background='#050506'");
    setTimeout(() => (black = false), 200);
    await wait(500);
    win.emit("focus");
    is("nothing drawn: loaded again", (await until(before + 1, 10)) === before + 1 && /here/.test(await words()), loads - before);
    const log = fs.readFileSync(path.join(folder, "window.log"), "utf-8");
    console.log(log);
    is("written in the log", /the page stopped/.test(log) && /nothing was drawn/.test(log));
  } catch (e) {
    is("no error", false, e?.stack ?? e);
  }
  fs.rmSync(folder, { recursive: true, force: true });
  app.exit(bad ? 1 : 0);
});
