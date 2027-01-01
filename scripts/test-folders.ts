/** npx tsx scripts/test-folders.ts: a request over an open folder is done with its files; the script that asks the Explorer, on a stand-in. */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DATA_DIR, STATE, WORK } from "../server/config.ts";
import { type Question, askIn } from "../server/folder.ts";
import { forFolder, goodName, namedFolder, notHere, onFolder, setFilesHand } from "../server/foldersLive.ts";

fs.mkdirSync(WORK, { recursive: true });
let bad = 0;
const is = (what: string, ok: unknown, saw: unknown = "") => { console.log(`${ok ? "ok  " : "BAD "} ${what} ${ok ? "" : JSON.stringify(saw)?.slice(0, 2000)}`); if (!ok) bad++; };
for (const t of ["rename these", "put these PDFs in one folder", "sort my downloads", "delete the selected files", "انقل هذه الملفات الى مجلد جديد", "range ces fichiers", "undo", "which file is the biggest", "move the excel files to Work"]) is(`for the folder: ${t}`, forFolder(t));
for (const t of ["hello", "play a song on youtube", "what is the weather", "open chrome", "write an email to Sara"]) is(`not for the folder: ${t}`, !forFolder(t));
is("a folder named by the request", namedFolder("sort the files of my desktop") === "desktop" && namedFolder("tidy my downloads folder") === "downloads" && namedFolder("rename these") === "");
const g = (to: string, from: string, ask = "") => goodName(to, from, false, ask);
is("names: the ending stays, signs Windows does not take go", g("Trip", "a.JPG") === "Trip.JPG" && g("v1.2", "a.docx") === "v1.2.docx" && g("a/b: c?", "x.pdf") === "a-b- c.pdf" && g("x.png", "x.jpg") === "x.png.jpg" && g("x.txt", "x.log", "rename it to x.txt") === "x.txt" && typeof g("CON", "a.txt") === "object" && typeof g("  ", "a.txt") === "object");

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "nabih folders "))), home = path.join(root, "home"), at = path.join(home, "Downloads"), desk = path.join(home, "Desktop"), put = (n: string, t = n, d = at) => { fs.mkdirSync(path.dirname(path.join(d, n)), { recursive: true }); fs.writeFileSync(path.join(d, n), t); }, ls = (d = at) => (fs.existsSync(d) ? fs.readdirSync(d).sort().join("|") : "-");
const known = { home, downloads: at, desktop: desk };
is("never in what belongs to Windows or to a program", notHere(path.join(home, "AppData", "Local"), known) && notHere(path.join(root, "$Recycle.Bin"), known) && !notHere(at, known));
const fill = () => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(path.join(STATE, "folders-undo.json"), { force: true }); fs.mkdirSync(at, { recursive: true }); fs.mkdirSync(desk, { recursive: true }); ["b.pdf", "a.pdf", "photo 10.jpg", "photo 2.jpg", "notes.txt", "desktop.ini"].forEach((n) => put(n)); put("in/old.txt"); fs.utimesSync(path.join(at, "b.pdf"), new Date("2020-03-04T12:00"), new Date("2020-03-04T12:00")); };
let asked: Question[] = [], prompts: string[] = [], hands: any[] = [], chosen: string[] = [];
setFilesHand(async (a) => a.steps.map((s: any) => { hands.push(s); if (s.do === "look") return { do: "look", ok: true, path: at, known, selected: chosen.map((n) => path.join(at, n)) }; if (s.do === "recycle") for (const p of s.paths) fs.rmSync(p, { recursive: true }); return { do: s.do, ok: true }; }));
const win = { id: "7", title: "Downloads - File Explorer", program: "explorer", front: true };
const go = (ask: string, steps: any[] | any[][], yes = true) => { asked = []; prompts = []; hands = []; let i = 0; const l = (Array.isArray(steps[0]) ? steps : [steps]) as any[][]; return askIn.run(async (q) => (asked.push(q), { ok: yes }), () => onFolder({ ask, before: "", lang: "en", picture: false, online: "", say: () => {}, model: async (p: string) => (prompts.push(p), { here: true, steps: l[Math.min(i, l.length - 1)], done: ++i >= l.length, say: "Done." }) } as any, win as any)); };

fill(); chosen = ["b.pdf", "a.pdf"];
let r = await go("put these in one folder", [{ do: "move", files: ["selected"], to: "PDFs" }]);
is("the selected go in a new folder, without a question", ls(path.join(at, "PDFs")) === "a.pdf|b.pdf" && ls() === "PDFs|desktop.ini|in|notes.txt|photo 10.jpg|photo 2.jpg" && !asked.length && /say "undo"/.test(r?.text ?? "") && /SELECTED by the user \(2\)/.test(prompts[0]) && !/desktop\.ini/.test(prompts[0]), [r, ls(), prompts[0]]);
r = await go("undo", [{ do: "undo" }]);
is("  taken back: the files again where they were, the empty folder gone", ls() === "a.pdf|b.pdf|desktop.ini|in|notes.txt|photo 10.jpg|photo 2.jpg" && !/say "undo"/.test(r?.text ?? ""), [r, ls()]);
is("  nothing more to take back: said", /nothing to take back/.test((await go("undo", [{ do: "undo" }]))?.text ?? ""));
chosen = [];
await go("number the photos", [{ do: "number", files: ["*.jpg"], pattern: "Trip {n2}" }]);
is("many with one pattern, 2 before 10", fs.readFileSync(path.join(at, "Trip 01.jpg"), "utf-8") === "photo 2.jpg" && fs.readFileSync(path.join(at, "Trip 02.jpg"), "utf-8") === "photo 10.jpg", ls());
await go("turn the numbers around", [{ do: "number", files: ["Trip 02.jpg", "Trip 01.jpg"], pattern: "Trip {n2}" }]);
is("  names that change places", fs.readFileSync(path.join(at, "Trip 01.jpg"), "utf-8") === "photo 10.jpg" && fs.readFileSync(path.join(at, "Trip 02.jpg"), "utf-8") === "photo 2.jpg" && !/~nabih/.test(ls()), ls());
r = await go("call a.pdf b", [{ do: "rename", from: "a.pdf", to: "b" }]);
is("never written over: said", /is there already/.test(r?.text ?? "") && fs.readFileSync(path.join(at, "b.pdf"), "utf-8") === "b.pdf", [r, ls()]);
fill(); put("a.pdf", "other", path.join(at, "PDFs"));
await go("pdfs in PDFs", [{ do: "move", files: ["*.pdf"], to: "PDFs" }]);
is("  the same name in the other folder: both stay", ls(path.join(at, "PDFs")) === "a (2).pdf|a.pdf|b.pdf" && fs.readFileSync(path.join(at, "PDFs", "a.pdf"), "utf-8") === "other", ls(path.join(at, "PDFs")));
fill();
await go("sort by kind", [{ do: "move", files: ["files"], to: "{ext}" }, { do: "move", files: ["in"], to: "Folders" }]);
is("each to its own folder in one step", ls() === "Folders|JPG|PDF|TXT|desktop.ini" && ls(path.join(at, "PDF")) === "a.pdf|b.pdf", ls());
fill();
await go("copy the notes to the desktop", [{ do: "copy", files: ["notes.txt"], to: "desktop" }]);
is("to another folder of the user by its name", ls(desk) === "notes.txt" && /notes\.txt/.test(ls()));
r = await go("undo", [{ do: "undo" }]);
is("  a copy is not deleted by taking back", ls(desk) === "notes.txt");
r = await go("delete the pdfs", [{ do: "delete", files: ["*.pdf"] }], false);
is("deleting is asked, with the names; no: nothing", asked.length === 1 && asked[0].danger && /- a\.pdf\n- b\.pdf/.test(asked[0].detail) && /a\.pdf/.test(ls()) && /Nothing was changed/.test(r?.text ?? ""), [asked, r]);
await go("delete the pdfs", [{ do: "delete", files: ["*.pdf"] }]);
is("  yes: to the recycle bin", !/pdf/.test(ls()) && hands.some((h) => h.do === "recycle" && h.paths.length === 2));
for (const [what, step] of [["into AppData", { do: "move", files: ["notes.txt"], to: path.join(home, "AppData", "x") }], ["a file that is not there", { do: "move", files: ["ghost.txt"], to: "x" }], ["out of the folder by its name", { do: "rename", from: "../secret", to: "x" }], ["a folder into itself", { do: "move", files: ["in"], to: "in/deep" }]] as const) { const was = ls(); r = await go("do it", [step]); is(`  not done: ${what}`, /could not/.test(r?.text ?? "") && ls() === was, [r, ls()]); }
fs.mkdirSync(path.join(home, "Keep")); setFilesHand(async (a) => a.steps.map((s: any) => (s.do === "look" ? { do: "look", ok: true, path: home, known, selected: [] } : { do: s.do, ok: true })));
r = await go("rename Desktop", [{ do: "rename", from: "Desktop", to: "Old" }]);
is("  the folders of Windows itself keep their name", /folder of Windows itself/.test(r?.text ?? "") && fs.existsSync(desk), r);
setFilesHand(async (a) => a.steps.map((s: any) => (s.do === "look" ? { do: "look", ok: true, path: "::{20D04FE0-3AEA-1069-A2D8-08002B30309D}", known, selected: [] } : { do: s.do, ok: true })));
is("This PC is no folder: goes on as usual", (await go("rename these", [{ do: "undo" }])) === null);

// ---- the script
const dir = path.join(root, "ps"), script = path.join(dir, "files.ps1"), part = /#region attach[\s\S]*?#endregion/, real = fs.readFileSync(path.join(DATA_DIR, "apps", "files.ps1"), "utf-8"), shell = process.platform === "win32" ? "powershell.exe" : "pwsh", policy = process.platform === "win32" ? ["-ExecutionPolicy", "Bypass"] : [];
fs.mkdirSync(dir); is("the script: the part that finds the Explorer, and only plain letters", part.test(real) && /^[\x00-\x7f]*$/.test(real));
fs.writeFileSync(script, real.replace(part, () => `Add-Type -TypeDefinition @'
using System; using System.Collections; using System.Collections.Generic;
public class FItem { public string Path; } public class FSelf { public string Path; }
public class FItems : List<FItem> { }
public class FFolder { public FSelf Self = new FSelf(); public FItem ParseName(string n) { return n == "ghost" ? null : new FItem { Path = n }; } }
public class FDoc { public FFolder Folder = new FFolder(); public FItems Sel = new FItems(); public FItems SelectedItems() { return Sel; } public void Refresh() { } public void SelectItem(object i, int f) { Console.Error.WriteLine("sel " + ((FItem)i).Path + " " + f); } }
public class FWin { public int HWND; public string LocationName; public FDoc Document = new FDoc(); public void Navigate(string p) { Console.Error.WriteLine("go " + p); } public FWin(int h, string n, string p, params string[] s) { HWND = h; LocationName = n; Document.Folder.Self.Path = p; foreach (var x in s) Document.Sel.Add(new FItem { Path = x }); } }
public class FShell { public ArrayList Windows() { return new ArrayList { new FWin(7, "Work", "C:/Work"), new FWin(7, "Downloads", "C:/Down", "C:/Down/a.txt"), new FWin(8, "Same", "C:/1"), new FWin(8, "Same", "C:/2") }; } }
'@
function Attach { return (New-Object FShell) }
function Known { return @{ desktop = 'C:/Desk' } }
function Recycle([string]$path, [bool]$folder) { [Console]::Error.WriteLine("bin $path $folder") }`));
const run = (window: string, title: string, steps: object[], which = script): { did: any[]; log: string } => { const f = path.join(dir, "s.json"); fs.writeFileSync(f, JSON.stringify({ window, title, steps })); const x = spawnSync(shell, ["-NoProfile", "-NonInteractive", ...policy, "-File", which], { env: { ...process.env, NABIH_STEPS_FILE: f }, encoding: "utf-8" }); try { return { did: JSON.parse(x.stdout.slice(x.stdout.indexOf("{"))).results, log: x.stderr }; } catch { console.log(x.stdout + x.stderr); return { did: [], log: "" }; } };
if (!spawnSync(shell, ["-NoProfile", "-c", "1"]).error) {
  let x = run("7", "Downloads and 1 more tab - File Explorer", [{ do: "look" }, { do: "select", paths: ["C:/Down/a.txt", "C:/Down/b.txt"] }, { do: "go", path: "C:/Work" }, { do: "recycle", paths: [script] }]);
  is("the tab in front, what is selected there, shown, selected, to the bin", x.did[0]?.path === "C:/Down" && [x.did[0].selected].flat().join() === "C:/Down/a.txt" && x.did[0].known.desktop === "C:/Desk" && x.did[1].count === 2 && /sel a\.txt 29[\s\S]*sel b\.txt 1[\s\S]*go C:\/Work[\s\S]*bin .*files\.ps1 False/.test(x.log), x);
  is("two tabs with one name: said", /several tabs/.test(run("8", "Same - File Explorer", [{ do: "look" }]).did[0]?.why ?? ""));
  is("no window: only the known folders", run("9", "x", [{ do: "look" }]).did[0]?.ok === true);
  if (process.platform === "win32") {
    const f = path.join(root, "to the bin.txt"); fs.writeFileSync(f, "x"); x = run("", "", [{ do: "look" }, { do: "recycle", paths: [f] }], path.join(DATA_DIR, "apps", "files.ps1"));
    is("on Windows: the folders of the user, and the true recycle bin", fs.existsSync(x.did[0]?.known?.desktop ?? "") && x.did[1]?.ok && !fs.existsSync(f), x);
  }
}
try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* a temporary folder */ }
console.log(bad ? `${bad} BAD` : "all right");
process.exit(bad ? 1 : 0);
