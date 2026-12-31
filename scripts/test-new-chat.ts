/** npx tsx scripts/test-new-chat.ts: a new conversation sees nothing of the others: files, last presentation, last video, map layers. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih chats "));
process.env.NABIH_WORK_DIR = dir;
const { OUT, UPLOADS, STATE, FOLDER_STATE, ensureWorkDirs } = await import("../server/config.ts");
const { ownFiles, notMine, freeName } = await import("../server/ownFiles.ts");
await import("../server/app.ts");
const { walkFolder } = await import("../server/folder.ts");
const { list_files } = await import("../server/files.ts");
const { find_files } = await import("../server/docTools.ts");
const { layerNames, layersPrompt } = await import("../server/gis.ts");
const { namedFiles, slidesToChange } = await import("../server/drive.ts");
const { edit_video } = await import("../server/video.ts");
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)}`); if (!ok) bad++; };
ensureWorkDirs();
const old = new Date(Date.now() - 60_000), put = (p: string, aged = true) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, "{}"); if (aged) fs.utimesSync(p, old, old); return p; };
/** One request of a conversation. */
const ask = <T,>(conv: string, said: string, given: string[], work: () => T | Promise<T>) => new Promise<T>((ok, no) => setImmediate(async () => { const end = ownFiles(conv, said, given); try { ok(await work()); } catch (e) { no(e); } finally { end(); } }));
const names = () => walkFolder().map((p) => path.basename(p)).sort().join();

// Left by a version that knew no owners.
put(path.join(OUT, "ancien.docx"));
put(path.join(UPLOADS, "ventes.xlsx"));
await ask("A", "make slides from it", ["ventes.xlsx"], () => {
  is("a conversation sees the file it was given, nothing older", names() === "ventes.xlsx", names());
  put(path.join(OUT, "bilan.pptx"), false); put(path.join(OUT, "تقرير السنة.docx"), false); put(path.join(STATE, "gis", "routes.json"), false); put(path.join(FOLDER_STATE, "videos", "film.json"), false);
  is("and what it makes", names() === "bilan.pptx,ventes.xlsx,تقرير السنة.docx", names());
});
for (const p of [path.join(OUT, "bilan.pptx"), path.join(OUT, "تقرير السنة.docx"), path.join(STATE, "gis", "routes.json"), path.join(FOLDER_STATE, "videos", "film.json")]) fs.utimesSync(p, old, old);
await ask("B", "make the presentation better", [], async () => {
  is("a new conversation: no file", names() === "" && /empty/.test(list_files().text) && /No file/.test(find_files({}).text), [names(), list_files().text, find_files({}).text]);
  is("not the last presentation, not the last video", !slidesToChange("make the presentation better", []) && /no video to edit/.test((await edit_video({})).text));
  is("no map layer", !layerNames().length && !layersPrompt(), layerNames());
  is("a name without its end opens nothing", !namedFiles("summarise the bilan").length, namedFiles("summarise the bilan"));
  is("a tool cannot open it either", notMine({ path: "resultats/bilan.pptx" }) !== "" && notMine({ paths: ["uploads/ventes.xlsx"] }) !== "" && notMine({ path: "resultats/new.docx" }) === "");
  is("its document does not replace the one of the other", freeName("write_report", { filename: "تقرير السنة" }).filename === "تقرير السنة 2" && freeName("create_presentation", { filename: "bilan.pptx" }).filename === "bilan 2.pptx" && freeName("write_report", { filename: "neuf" }).filename === "neuf", freeName("write_report", { filename: "تقرير السنة" }));
});
await ask("A", "again", [], () => is("back in the first one, all is there", names() === "bilan.pptx,ventes.xlsx,تقرير السنة.docx" && layerNames().join() === "routes" && freeName("create_presentation", { filename: "bilan.pptx" }).filename === "bilan.pptx", [names(), layerNames()]));
await ask("C", "compare it with تقرير السنة.docx", [], () => is("a file named in full by the user is found, only that one", names() === "تقرير السنة.docx" && !notMine({ path: "resultats/تقرير السنة.docx" }), names()));
await ask("D", "the file my-ventes.xlsx", [], () => is("a longer name is not that file", names() === "", names()));
await ask("E", "read it", ["ventes.xlsx"], () => is("the same file given again is in both", names() === "ventes.xlsx", names()));
await Promise.all([ask("F", "", [], async () => { put(path.join(OUT, "f.docx"), false); await new Promise((r) => setTimeout(r, 200)); }), ask("G", "", [], async () => new Promise((r) => setTimeout(r, 400)))]);
fs.utimesSync(path.join(OUT, "f.docx"), old, old);
await ask("F", "", [], () => is("two at the same time: the maker keeps its file", names() === "f.docx", names()));
is("outside a conversation (settings, deleting) all files are there", walkFolder().length === 5, names());
fs.rmSync(dir, { recursive: true, force: true });
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
