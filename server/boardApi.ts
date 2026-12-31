/** The addresses used by the Board tab. */
import { forgottenOn } from "./talk.ts";
import type { Express, Response } from "express";
import { readFor } from "./docling.ts";
import fs from "fs";
import path from "path";
import { OUT, UPLOADS, fileUrl, rel } from "./config.ts";
import { addMade, askBoard, boardOf, ownBoard, boards, createBoard, deleteBoard, exportCanvas, findOnBoard, importCanvas, keepPage, patchBoard, preview, readBoard, sizeOf, stale, tidyBoard, type Ask, type Board, exactPdf } from "./board.ts";
import { saveUpload } from "./files.ts";
import { executeTool } from "./tools.ts";
import { modelIsApi, upTo } from "./room.ts";
import { transcribePcm } from "./transcribe.ts";

export { addMade };
type Chat = (settings: any, signal: AbortSignal) => Promise<Ask["chat"]>;

export function boardRoutes(app: Express, o: { sse: (res: Response, m: Record<string, unknown>) => void; chat: Chat; /** Claude, ChatGPT or Grok answers. */ online: (settings: any) => Promise<boolean>; friendly: (m: string) => string }): void {
  const full = (b: Board) => ({ ...b, stale: stale(b) });
  const answer = (res: Response, work: () => unknown) => Promise.resolve().then(work).then((v) => res.json(v ?? { ok: true }), (e) => res.status(400).json({ error: e instanceof Error ? e.message : String(e) }));

  app.get("/api/boards", (_req, res) => void answer(res, () => ({ items: boards() })));
  app.post("/api/boards", (req, res) => void answer(res, () => (req.body?.canvas ? importCanvas(String(req.body.name ?? "Board"), String(req.body.canvas)) : createBoard(String(req.body?.name ?? "")))));
  /** The board of a conversation; `own` is the one made for it, also when the user chose another. */
  app.get("/api/board-of", (req, res) => void answer(res, () => ({ ...full(boardOf(String(req.query.conv ?? ""), String(req.query.chosen ?? ""), String(req.query.name ?? ""))), own: ownBoard(String(req.query.conv ?? "")) })));
  app.get("/api/boards/:id", (req, res) => void answer(res, () => full(readBoard(req.params.id))));
  app.post("/api/boards/:id", (req, res) => void answer(res, () => ({ rev: patchBoard(req.params.id, req.body ?? {}).rev })));
  app.post("/api/boards/:id/delete", (req, res) => void answer(res, () => deleteBoard(req.params.id)));
  app.post("/api/boards/:id/tidy", (req, res) => void answer(res, () => full(tidyBoard(req.params.id, req.body?.cards))));
  app.post("/api/boards/:id/export", (req, res) => void answer(res, () => { const p = exportCanvas(req.params.id); return { path: p, url: fileUrl(path.join(OUT, path.basename(p))) }; }));
  app.get("/api/boards/:id/find", (req, res) => void answer(res, async () => ({ items: await readFor.run(req.params.id, () => findOnBoard(req.params.id, String(req.query.q ?? ""))) })));
  app.get("/api/board-preview", (req, res) => void answer(res, () => preview(String(req.query.path ?? ""))));

  /** The files that can be put on a board, the newest first. */
  app.get("/api/board-files", (_req, res) => void answer(res, () => ({
    items: [UPLOADS, OUT].flatMap((d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isFile() && !/^[.~]/.test(e.name)).map((e) => ({ path: rel(path.join(d, e.name)), at: fs.statSync(path.join(d, e.name)).mtimeMs })) : [])).sort((a, b) => b.at - a.at).slice(0, 400),
  })));
  /** A file dropped on the board: kept in uploads/, a recording is written down. */
  app.post("/api/board-file", (req, res) => void answer(res, async () => {
    const { name = "", data = "", pcm = "" } = req.body ?? {};
    const p = saveUpload(String(name), String(data).replace(/^data:[^,]*,/, "")), c = { kind: "file" as const, title: path.basename(p), path: rel(p) };
    let text: string | undefined, note: string | undefined;
    if (pcm) try {
      text = (await transcribePcm(String(pcm))).text;
    } catch (e) {
      note = e instanceof Error ? e.message : String(e);
    }
    // Read now, so that the first question does not wait; what goes wrong is said when it is asked.
    void readFor.run(String(req.body?.board ?? ""), () => exactPdf(rel(p))).catch(() => {});
    return { card: { ...c, ...sizeOf(c), text }, note };
  }));
  /** A web page or a video put on the board: its text is read once and kept. */
  app.post("/api/board-link", (req, res) => void answer(res, async () => {
    const url = String(req.body?.url ?? "").trim();
    if (!/^https?:\/\/\S+$/i.test(url)) throw new Error("this is not a web address");
    let title = new URL(url).hostname.replace(/^www\./, ""), text = "";
    if (req.body?.web !== false) {
      const video = /(youtube\.com\/(watch|shorts)|youtu\.be\/)/i.test(url);
      const r = video ? await executeTool("youtube", { action: "transcript", url }).then((t) => (t.ok ? t : executeTool("youtube", { action: "details", url }))) : null;
      const page = r?.ok ? r : await executeTool("web_read", { urls: [url] });
      if (page.ok) {
        const body = page.text.replace(/^<{2,}.*$|^>{2,}.*$|^\W*(BEGIN|END)\b.*$/gm, "").trim();
        title = (/^#+\s*(.+?)(?:\s+[—–-]\s+https?:\S+)?\s*$/m.exec(body)?.[1] ?? /"([^"]{4,200})"/.exec(body.slice(0, 400))?.[1] ?? title).slice(0, 200);
        text = body;
        keepPage(url, body);
      }
    }
    const lines = text.split("\n").map((l) => l.trim()).filter((l) => l.length > 40 && !/^#|https?:\/\//.test(l));
    const c = { kind: "web" as const, title, url, text: lines.slice(0, 2).join("\n").slice(0, 320) || undefined };
    return { card: { ...c, ...sizeOf(c) } };
  }));

  app.post("/api/board-ask", async (req, res) => {
    const { board = "", cards = [], question = "", before = [], settings = {} } = req.body ?? {};
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders?.();
    const abort = new AbortController(), alive = setInterval(() => !res.writableEnded && res.write(": still working\n\n"), 20_000);
    res.on("close", () => (clearInterval(alive), !res.writableFinished && abort.abort()));
    try {
      if (!String(question).trim()) throw new Error("write a question");
      modelIsApi(await o.online(settings));
      const chat = await o.chat(settings, abort.signal);
      const r = await readFor.run(String(board), () => askBoard({
        board: String(board), hide: forgottenOn(String(board)), cards: Array.isArray(cards) ? cards.map(String) : [], question: String(question).slice(0, upTo(4000)), before: Array.isArray(before) ? before : [], signal: abort.signal,
        say: (text) => o.sse(res, { type: "status", text }), write: (text) => o.sse(res, { type: "text", text }), chat,
      }));
      o.sse(res, { type: "done", ...r });
    } catch (e) {
      if (!abort.signal.aborted) o.sse(res, { type: "error", error: o.friendly(e instanceof Error ? e.message : String(e)) });
    } finally {
      if (!res.writableEnded) res.end();
    }
  });
}
