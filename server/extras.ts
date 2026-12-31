/**
 * Read a text aloud (the voices of Pocket TTS, those of Windows for Arabic), compare two documents, and requests that Nabih does by itself at a given time
 * (Windows Task Scheduler + "nabih" in a terminal). Everything stays on this computer.
 */
import { Cron } from "croner";
import { ChildProcess, execFile, spawn } from "child_process";
import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { CLI, OUT, ROOT, STATE, WORK, rel, safeName, workPath } from "./config.ts";
import { upTo } from "./room.ts";
import { ToolOutput, read_document, writeDocx } from "./files.ts";
import { agreed } from "./folder.ts";
import type { Live } from "./audio.ts";

const WIN = process.platform === "win32";
/** Values go through the environment: nothing of the user's text is ever part of the script. */
function powershell(script: string, values: Record<string, string>, timeout = 120000): Promise<{ code: number; out: string; err: string }> {
  return new Promise((done) => {
    const p = execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `[Console]::OutputEncoding=[Text.Encoding]::UTF8;$ErrorActionPreference='Stop';${script}`],
      { windowsHide: true, timeout, maxBuffer: 5e6, env: { ...process.env, ...values } },
      (e, out, err) => done({ code: e ? Number(p.exitCode) || 1 : 0, out: String(out).trim(), err: String(err).trim().slice(0, 600) }));
  });
}

// ------------------------------------------------------------------ read aloud
const TTS = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$S=[Windows.Media.SpeechSynthesis.SpeechSynthesizer,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$R=[Windows.Media.SpeechSynthesis.SpeechSynthesisStream,Windows.Media.SpeechSynthesis,ContentType=WindowsRuntime]
$V=@($S::AllVoices | Where-Object { $_.Language -like ($env:NABIH_LANG+'*') })
if(-not $V.Count){ Write-Output ('NOVOICE '+(($S::AllVoices | ForEach-Object { $_.Language } | Sort-Object -Unique) -join ', ')); exit 0 }
$s=New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$s.Voice=$V[0]
$s.Options.SpeakingRate=[double]::Parse($env:NABIH_RATE,[Globalization.CultureInfo]::InvariantCulture)
$m=([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*1' })[0]
$t=$m.MakeGenericMethod($R).Invoke($null,@($s.SynthesizeTextToStreamAsync([IO.File]::ReadAllText($env:NABIH_TEXT))))
$t.Wait()
$n=[System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($t.Result)
$f=[IO.File]::Create($env:NABIH_WAV)
$n.CopyTo($f)
$f.Close()
Write-Output ('VOICE '+$V[0].DisplayName)`;
let playing: ChildProcess | null = null;
function hush() {
  playing?.kill();
  playing = null;
}
process.once("exit", hush);
/** Plays the pieces of a folder one after the other, as their numbers come on its input; the folder goes with it. */
export const PLAYER = "$p=New-Object Media.SoundPlayer; while($null -ne ($n=[Console]::In.ReadLine())){ $f=Join-Path $env:NABIH_DIR ($n.Trim()+'.wav'); try{ $p.SoundLocation=$f; $p.PlaySync() }catch{}; Remove-Item -LiteralPath $f -Force -ErrorAction SilentlyContinue }";
function livePlayer(): Live & { end: () => void } {
  hush();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih_voice_"));
  const p = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", PLAYER], { windowsHide: true, stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, NABIH_DIR: dir } });
  p.on("error", () => {}).on("close", () => { if (playing === p) playing = null; setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 500).unref(); });
  p.stdin!.on("error", () => {});
  playing = p;
  return { dir, count: 0, ready: (n) => void (p.stdin!.writable && p.stdin!.write(`${n}\n`)), end: () => void p.stdin!.end() };
}

/** What is written for the eye is not read. */
export const plainSpeech = (t: string) => t.replace(/https?:\/\/\S+/g, " ").replace(/[*_#`|>]+/g, " ").replace(/[ \t]+/g, " ").trim().slice(0, 30000);
/** Most of the letters are Arabic (a French letter with one Arabic name is French). */
const inArabic = (text: string) => (text.match(/[\u0600-\u06FF]/g) ?? []).length > (text.match(/\p{Script=Latin}/gu) ?? []).length;
export const tongueOf = (text: string) => (inArabic(text) ? "ar" : /[éèêàçùœ]|\b(le|la|les|des|est|une|dans|pour)\b/i.test(text) ? "fr" : "en");
const TONGUES: Record<string, string> = { ar: "Arabic", fr: "French", en: "English", es: "Spanish", de: "German", it: "Italian", pt: "Portuguese", nl: "Dutch" };
/** The voice of Windows for this language, in a WAV. Gives its name. */
export async function windowsVoice(text: string, lang: string, out: string, speed: number, wait = 300000): Promise<string> {
  if (!WIN) throw new Error(`${TONGUES[lang] ?? "this language"} is read with the voices of Windows: it works in the Windows version only`);
  const txt = path.join(os.tmpdir(), `nabih_${process.pid}_${Date.now()}.txt`), tmp = `${txt}.wav`;
  fs.writeFileSync(txt, text, "utf-8");
  try {
    const r = await powershell(TTS, { NABIH_TEXT: txt, NABIH_WAV: tmp, NABIH_LANG: lang, NABIH_RATE: String(speed) }, wait);
    if (/^NOVOICE/m.test(r.out)) throw new Error(`this Windows has no ${TONGUES[lang]} voice (it has: ${r.out.replace(/^NOVOICE /, "") || "none"}). Tell the user how to add it: Windows Settings > Time & language > Speech > Add voices. It is free.`);
    if (r.code || !fs.existsSync(tmp)) throw new Error(`Windows could not read the text: ${r.err || r.out}`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, fs.readFileSync(tmp));
    return r.out.replace(/^VOICE /, "");
  } finally {
    fs.rmSync(txt, { force: true });
    fs.rmSync(tmp, { force: true });
  }
}
export async function speak(a: Record<string, any>, say?: (s: string) => void, signal?: AbortSignal): Promise<ToolOutput> {
  if (a.stop === true) {
    const was = Boolean(playing);
    hush();
    return { text: was ? "Stopped reading." : "Nothing was being read." };
  }
  let text = String(a.text ?? "").trim(), part = "";
  if (a.path) {
    const d = await read_document({ path: String(a.path), max_chars: 30000 });
    if (d.text.startsWith("ERROR")) return d;
    // The notes of Nabih to the model are not part of the document.
    text = d.text.replace(/\n\.\.\. \[cut: [^\]]*\]\s*$/, () => ((part = " Only the first 30000 letters were read: the document is longer."), "")).replace(/\n*\[This document contains \d+ image\(s\)[\s\S]*$/, "");
  }
  text = plainSpeech(text);
  if (!text) return { text: "ERROR: give text, or path of the document to read." };
  // The letters decide between Arabic and the others, whatever the model says: a French voice reads Arabic as nonsense.
  const said = String(a.language ?? "").toLowerCase(), lang = /^(ar|fr|en|es|de|it|pt|nl)$/.test(said) && (said === "ar") === inArabic(text) ? said : tongueOf(text);
  const { ARABIC_VOICES, POCKET, VOICES, pocket } = await import("./audio.ts");
  const stem = safeName(String(a.filename || (a.path ? path.parse(String(a.path)).name : "lecture"))).replace(/\.\w{2,4}$/, "");
  const wav = path.join(OUT, `${stem}.wav`);
  const speed = Math.min(3, Math.max(0.5, Number(a.speed) || 1));
  const play = (file: string) => {
    hush();
    if (a.play !== false && WIN) playing = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "(New-Object Media.SoundPlayer $env:NABIH_WAV).PlaySync()"], { windowsHide: true, stdio: "ignore", env: { ...process.env, NABIH_WAV: file } }).on("error", () => {});
  };
  let why = "";
  const maker = lang === "ar" ? "VoxCPM2" : "Pocket TTS";
  const voice = String(a.voice ?? "").toLowerCase();
  // Heard from its first sentences on, while the rest is made. At another speed the sound is changed at the end: heard then.
  let live: ReturnType<typeof livePlayer> | undefined;
  const onStop = () => hush();
  signal?.addEventListener("abort", onStop, { once: true });
  if (POCKET[lang] && voice !== "windows") try {
    fs.mkdirSync(OUT, { recursive: true });
    if (WIN && a.play !== false && speed === 1) live = livePlayer();
    const who = await pocket(text, lang, voice, speed, wav, say, live, signal);
    if (signal?.aborted) return { text: `Stopped. What was said so far is in ${rel(wav)}.`, links: [wav] };
    let file = wav;
    if (/\.mp3$/i.test(String(a.filename ?? ""))) {
      const { edit_audio } = await import("./audio.ts");
      const m = await edit_audio({ action: "convert", paths: [rel(wav)], format: "mp3", filename: `${stem}.mp3` }, say);
      if (m.links?.[0]) file = m.links[0];
    }
    if (live?.count) live.end();
    else play(wav);
    return { text: `${a.play === false || !WIN ? "Made" : "Reading aloud now, and saved as"} ${rel(file)} (${maker}, voice ${who}, ${TONGUES[lang]}).${voice && voice !== who.toLowerCase() ? ` The voice "${voice}" does not speak ${TONGUES[lang]}; there are: ${(lang === "ar" ? ARABIC_VOICES : VOICES).join(", ")}.` : ""} To stop: speak with stop = true.${part}`, links: [file] };
  } catch (e: any) {
    if (signal?.aborted) return { text: "ERROR: stopped by the user" };
    why = String(e?.message ?? e);
    if (live) hush();
  } finally {
    signal?.removeEventListener("abort", onStop);
  }
  try {
    const who = await windowsVoice(text, lang, wav, speed);
    play(wav);
    return { text: `${a.play === false ? "Made" : "Reading aloud now, and saved as"} ${rel(wav)} (${who}${why ? `; the voices of ${maker} were not used: ${why}` : ""}). To stop: speak with stop = true.${part}`, links: [wav] };
  } catch (e: any) {
    return { text: `ERROR: ${e?.message ?? e}${why ? ` (${maker} did not work either: ${why})` : ""}` };
  }
}

/** A spoken answer, in pieces for the window that plays them: heard from its first sentences on. */
export async function sayAloud(said: string, piece: (wav: Buffer) => void, say: (s: string) => void, signal: AbortSignal): Promise<void> {
  const text = plainSpeech(said).slice(0, 4000);
  if (!text) return;
  const lang = tongueOf(text), { fetchQuickVoice, quickSay, quickVoiceHere } = await import("./quickVoice.ts"), { wavBytes } = await import("./audio.ts"), { numbersInArabic } = await import("./arabicNumbers.ts");
  const windows = async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih_say_")), out = path.join(dir, "all.wav");
    try {
      await windowsVoice(text, lang, out, 1, 20_000);
      if (!signal.aborted) piece(fs.readFileSync(out));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  // While its own voice is on the way (once), the voice of Windows answers, when it has one for this language.
  if (!quickVoiceHere()) {
    const coming = fetchQuickVoice(say);
    coming.catch(() => {});
    if (WIN) try { return await windows(); } catch { /* none for this language: wait for its own */ }
    await coming;
  }
  if (signal.aborted) return;
  let given = 0;
  try {
    await quickSay(lang === "ar" ? numbersInArabic(text) : text, lang, (rate, pcm) => { given++; piece(wavBytes(rate, pcm)); }, signal);
  } catch (e: any) {
    if (signal.aborted) return;
    if (given || !WIN) throw e;
    await windows().catch((w) => { throw new Error(`${e?.message ?? e}; ${w?.message ?? w}`); });
  }
}

// ------------------------------------------------------------------ two versions of a document
/** Longest common subsequence: which items of a and b go together. */
function align<T>(a: T[], b: T[], same: (x: T, y: T) => boolean): Array<[number, number]> {
  const w = b.length + 1;
  const m = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) m[i * w + j] = same(a[i], b[j]) ? m[(i + 1) * w + j + 1] + 1 : Math.max(m[(i + 1) * w + j], m[i * w + j + 1]);
  const out: Array<[number, number]> = [];
  for (let i = 0, j = 0; i < a.length && j < b.length; ) {
    if (same(a[i], b[j])) out.push([i++, j++]);
    else if (m[(i + 1) * w + j] >= m[i * w + j + 1]) i++;
    else j++;
  }
  return out;
}
const eq = (x: string, y: string) => x === y;
/** The same for lines of long documents: what is equal at both ends and the lines written once in each cut the work in small parts. */
function alignLines(a: string[], b: string[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const part = (a0: number, a1: number, b0: number, b1: number, deep: number) => {
    const tail: Array<[number, number]> = [];
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) out.push([a0++, b0++]);
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) tail.push([--a1, --b1]);
    if (a0 < a1 && b0 < b1) {
      if ((a1 - a0) * (b1 - b0) <= 4_000_000) for (const [i, j] of align(a.slice(a0, a1), b.slice(b0, b1), eq)) out.push([a0 + i, b0 + j]);
      else if (deep < 20) {
        const once = (l: string[], s: number, e: number) => {
          const m = new Map<string, number>();
          for (let i = s; i < e; i++) m.set(l[i], m.has(l[i]) ? -1 : i);
          return m;
        };
        const mb = once(b, b0, b1);
        const pairs = [...once(a, a0, a1)].filter(([t, i]) => i >= 0 && (mb.get(t) ?? -1) >= 0).map(([t, i]) => [i, mb.get(t)!] as [number, number]).sort((x, y) => x[0] - y[0]);
        // The longest run of them that is in the same order in both.
        const top: number[] = [], back: number[] = [];
        pairs.forEach(([, j], k) => {
          let lo = 0, hi = top.length;
          while (lo < hi) {
            const mid = (lo + hi) >> 1;
            if (pairs[top[mid]][1] < j) lo = mid + 1;
            else hi = mid;
          }
          back[k] = lo ? top[lo - 1] : -1;
          top[lo] = k;
        });
        const chain: Array<[number, number]> = [];
        for (let k = top.length ? top[top.length - 1] : -1; k >= 0; k = back[k]) chain.push(pairs[k]);
        let [i, j] = [a0, b0];
        if (chain.length) for (const [p, q] of chain.reverse()) {
          part(i, p, j, q, deep + 1);
          out.push([p, q]);
          [i, j] = [p + 1, q + 1];
        }
        if (chain.length) part(i, a1, j, b1, deep + 1);
      }
    }
    for (const t of tail.reverse()) out.push(t);
  };
  part(0, a.length, 0, b.length, 0);
  return out;
}
/** The words that changed in a paragraph: [-old-] {+new+}. */
function words(a: string, b: string): string {
  const [x, y] = [a.split(/\s+/), b.split(/\s+/)];
  const out: string[] = [];
  let [i, j] = [0, 0];
  for (const [p, q] of [...align(x, y, eq), [x.length, y.length]]) {
    if (i < p) out.push(`[-${x.slice(i, p).join(" ")}-]`);
    if (j < q) out.push(`{+${y.slice(j, q).join(" ")}+}`);
    if (p < x.length) out.push(x[p]);
    [i, j] = [p + 1, q + 1];
  }
  return out.join(" ");
}
export interface TextChange { kind: "added" | "removed" | "changed"; before: string; after: string }
export function compareTexts(a: string, b: string): TextChange[] {
  const split = (t: string) => t.split(/\n+/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const [x, y] = [split(a), split(b)];
  const out: TextChange[] = [];
  let [i, j] = [0, 0];
  for (const [p, q] of [...alignLines(x, y), [x.length, y.length]]) {
    const gone = x.slice(i, p);
    const come = y.slice(j, q);
    const near = (s: string, t: string) => {
      const [m, n] = [new Set(s.split(" ")), new Set(t.split(" "))];
      return [...m].filter((w) => n.has(w)).length / Math.max(m.size, n.size) >= 0.4;
    };
    // A removed paragraph and an added one that are alike: the same one, changed.
    let [g, c] = [0, 0];
    const pairs = gone.length * come.length < 250000 ? align(gone, come, near) : [];
    for (const [s, t] of [...pairs, [gone.length, come.length]]) {
      while (g < s) out.push({ kind: "removed", before: gone[g++], after: "" });
      while (c < t) out.push({ kind: "added", before: "", after: come[c++] });
      if (s < gone.length) out.push({ kind: "changed", before: gone[g++], after: come[c++] });
    }
    [i, j] = [p + 1, q + 1];
  }
  return out;
}

export async function compare_documents(a: Record<string, any>): Promise<ToolOutput> {
  const texts: string[] = [];
  for (const f of [a.old_file, a.new_file]) {
    const p = workPath(String(f ?? ""));
    if (!f || !fs.existsSync(p)) return { text: `ERROR: file not found: ${f}` };
    if (/\.(xlsx?|xlsm|csv|ods)$/i.test(p)) return { text: "ERROR: for Excel files use compare_excel." };
    const d = await read_document({ path: String(f), max_chars: 1e9 });
    if (d.text.startsWith("ERROR")) return d;
    if (d.text.startsWith("(no text found")) return { text: `ERROR: ${f} has no text: it is probably a scan.` };
    texts.push(d.text);
  }
  const list = compareTexts(texts[0], texts[1]);
  if (!list.length) return { text: "The two documents have exactly the same text (fonts, colours and pictures are not compared)." };
  const n = (k: TextChange["kind"]) => list.filter((c) => c.kind === k).length;
  const total = `${n("changed")} paragraph(s) changed, ${n("added")} added, ${n("removed")} removed`;
  const cell = (s: string) => s.replace(/\|/g, "/").slice(0, 1500) || "—";
  const name = `${path.parse(String(a.old_file)).name} ↔ ${path.parse(String(a.new_file)).name}`;
  const out = await writeDocx(`comparaison_${safeName(path.parse(String(a.new_file)).name)}.docx`, `Comparaison : ${name}`,
    `${n("changed")} modifié(s), ${n("added")} ajouté(s), ${n("removed")} supprimé(s)\n\n| | ${path.basename(String(a.old_file))} | ${path.basename(String(a.new_file))} |\n| --- | --- | --- |\n${list.slice(0, upTo(400, 5000)).map((c) => `| ${{ changed: "Modifié", added: "Ajouté", removed: "Supprimé" }[c.kind]} | ${cell(c.before)} | ${cell(c.after)} |`).join("\n")}`);
  let size = 0;
  const lines = list.map((c) => (c.kind === "changed" ? `~ ${words(c.before, c.after)}` : c.kind === "added" ? `+ ${c.after}` : `- ${c.before}`).slice(0, upTo(900, 20_000)));
  const shown = lines.filter((l) => (size += l.length) < upTo(6000, 380_000));
  return { text: `${total}. Table of all the differences: ${rel(out)}\n(~ changed, with [-old-] {+new+}; + added; - removed)\n${shown.join("\n")}${shown.length < lines.length ? `\n… ${lines.length - shown.length} more in the file` : ""}`, links: [out] };
}

// ------------------------------------------------------------------ requests at a given time
const TASKS = path.join(STATE, "schedule");
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
interface Task { id: string; request: string; folder: string; when: string; open: boolean; made: string; cron?: string; times?: number; until?: string }
const tasks = (): Task[] => {
  try {
    return fs.readdirSync(TASKS).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(TASKS, f), "utf-8")) as Task).sort((x, y) => x.made.localeCompare(y.made));
  } catch {
    return [];
  }
};
/** A page or a file must never be able to plant a task: only a message of the user that speaks of a time. */
let wanted = false;
const AT_A_TIME = /\b(every|each|chaque|tous les|toutes les|kola?|kul)\s+(\d+ )?(working |single )?(days?|mornings?|evenings?|nights?|noon|weeks?|workdays?|((mon|tues|wednes|thurs|fri|satur|sun)days?)|jours?|matins?|soirs?|nuits?|semaines?|(lun|mar|mercre|jeu|vendre)dis?|samedis?|dimanches?|nhar|yo?um|sba7|simana)\b|\b(schedule (it|this|that|a|the|me|to)|automatically at|daily at|weekly at|programme[rz]|programme[- ](le|la|moi|ça)|planifie[rz]?|remind me|rappelle[- ]moi|(tomorrow|demain|ghed+a) (morning|evening|at|matin|soir|[àa]|m3a)(?=\s|$)|m3a \d)|\b(at|à)\s*\d{1,2}([:h]\d{0,2}|\s*(am|pm)\b)|(كل|كول)\s+(يوم|نهار|صباح|مساء|ليلة|عشية|[أا]سبوع|سيمانة|[إا]ثنين|اثنين|ثلاثاء|[أا]ربعاء|خميس|جمعة|سبت|[أا]حد)|يوميا|يومياً|أسبوعيا|(^|[\s،])((غدا|غداً|غدوا) (في|مع|على|الصباح|صباحا|الساعة|ف)|برمج|ذكرني|فكرني)(?=[\s،]|$)|تلقائيا/i;
/** "every 30 minutes", "each 2 hours", "hourly", a cron line. */
const OFTEN = /\b(every|each|chaque|toutes? les|tous les)\s+(\d+ |other |half |half an )?(minutes?|mins?|hours?|heures?|months?|mois)\b|\bhourly\b|\bcron(job| ?tab)?s?\b|كل\s+(\d+\s*|نصف\s+)?(دقيقة|دقائق|ساعة|ساعات|ساعتين|شهر)/i;
export const SCHEDULE_RE = new RegExp(`${AT_A_TIME.source}|${OFTEN.source}`, "i");
/** "Tell me when …", "keep an eye on …": the user names no time, Nabih proposes one and asks. */
export const WATCH_RE = /\b(keep (an eye|checking|watching|track)|check (it |this |that |on it )?(again|back|later)|monitor (this|that|the|my|it)|(let me know|tell me|notify me|warn me|alert me) (when|if|as soon)|surveille[rz]?|(pr[ée]viens|avertis|alerte)[- ]moi|dis[- ]moi (quand|d[èe]s que))\b|راقب|(أخبرني|اخبرني|نبهني|أعلمني|علمني|قول ليا) (عندما|حين|إذا|اذا|ملي|فاش)/i;
/** "Read this letter for me": to hear it, unless something else is asked with it ("read the file for me and find the total"). */
const FOR_ME = String.raw`^(?!.*(?:\b(?:and|then|summar\w*|explain\w*|translat\w*|tell|find|extract\w*|check\w*|what|how|which|et|puis|r[ée]sum\w*|expliqu\w*|tradui\w*|trouve\w*|dis|quel\w*)\b|لخص|ترجم|اشرح|شرح|استخرج|ثم|\?|؟)).*(?:\bread\b(?:\s+[^\s,;!]+){1,8}?\s+(?:for|to)\s+(?:me|us)\b|\blis[- ](?:moi|nous)\b|(?:^|\s)(?:اقرأ|اقرا|إقرأ|قرا|قرأ|قرى)\s+(?:لي|ليا|لينا|عليا|علي)(?:\s|$)|(?:^|\s)(?:اقرأ|اقرا|إقرأ|قرا|قرأ|قرى)(?:\s+\S+){1,6}?\s+(?:لي|ليا|لينا|عليا)(?:\s|$))`;
export const ALOUD_RE = new RegExp(String.raw`\b(aloud|out loud|read (it |this |that |the \w+ |[\w.-]+ )?to me|stop (reading|speaking|talking)|text to speech|say (it|this) (aloud|in)|[àa] (haute|voix haute)|lis[- ](le|la|moi|les)\b.*(voix|[ée]coute)|sound file of|pocket ?tts|tts|voice[- ]?over|(text|this|it|document|word|pdf) (in)?to (an? )?(audio|speech|voice|mp3|podcast)|en (audio|podcast))\b|(إلى|الى|لـ?) ?(صوت|أوديو|اوديو)|بصوت|سمعني|نسمعو|قراه ليا|voix haute|(?:arr[êe]te\w*|stoppe\w*)(?: de)? (?:la lecture|lire|parler)|\b(?:mp3|wav|fichier audio|audio) (?:de|du|of|from) (?:ce |cette |ces |this |the |la |le |les |l')?(?:texte?s?|document|lettre|letter|word|pdf|rapport|report)\b|${FOR_ME}`, "i");
export const setScheduleConsent = (question: string) => (wanted = SCHEDULE_RE.test(question));

/** "every 30 minutes" as a cron line; "" when it is not one of these. */
const often = (every: string) => {
  const m = /^(?:every |each )?(\d+|half an)?\s*(minutes?|mins?|hours?|months?)$/i.exec(every.trim()), n = /half/i.test(m?.[1] ?? "") ? 30 : Number(m?.[1] ?? 1);
  if (/^hourly$/i.test(every.trim())) return "0 * * * *";
  if (!m || !n) return "";
  if (/^month/i.test(m[2])) return n < 12 ? `0 8 1 */${n} *` : "";
  if (/^min/i.test(m[2]) || /half/i.test(m[1] ?? "")) return n < 60 ? `*/${n} * * * *` : n % 60 ? "" : `0 */${n / 60} * * *`;
  return n < 24 ? `0 */${n} * * *` : "";
};
/** The next times of a cron line (croner), in the time of this computer; or why it is refused. */
export function runsOf(line: string, count: number, from = new Date()): Date[] | string {
  const cron = line.trim().replace(/\s+/g, " ");
  if (cron.split(" ").length !== 5 && !/^@(hourly|daily|weekly|monthly|yearly|annually)$/i.test(cron)) return "ERROR: cron has five parts: minute hour day month weekday, e.g. */30 9-17 * * 1-5";
  let runs: Date[];
  try { runs = new Cron(cron, { paused: true }).nextRuns(Math.max(count, 12), from); } catch (e: any) { return `ERROR: this cron line is not right: ${String(e?.message ?? e).replace(/^\w+Pattern: /, "")}`; }
  if (!runs.length) return "ERROR: this cron line never comes.";
  if (runs.some((r, i) => i && r.getTime() - runs[i - 1].getTime() < 5 * 60_000 - 1)) return "ERROR: at most once every 5 minutes: each time the model works.";
  return runs.slice(0, count);
}

export function whenOf(a: Record<string, any>, now = new Date()): { trigger: string; at: string; days: string; text: string } | string {
  const h = /^(\d{1,2})(?:[:hH](\d{2})?)?\s*(am|pm)?$/i.exec(String(a.time ?? "").trim());
  let hour = h ? Number(h[1]) : NaN;
  if (h?.[3]) hour = (hour % 12) + (/pm/i.test(h[3]) ? 12 : 0);
  const min = Number(h?.[2] ?? 0);
  if (!h || hour > 23 || min > 59) return "ERROR: time = HH:MM, e.g. 08:00";
  const hm = `${String(hour).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  const every = String(a.every ?? "day").toLowerCase();
  if (every === "once") {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date ?? "")) ? String(a.date) : "";
    if (!d) return "ERROR: once needs date = YYYY-MM-DD";
    if (new Date(`${d}T${hm}:00`) <= now) return `ERROR: ${d} ${hm} is already past.`;
    return { trigger: "once", at: `${d}T${hm}:00`, days: "", text: `once, on ${d} at ${hm}` };
  }
  if (every === "day") return { trigger: "day", at: hm, days: "", text: `every day at ${hm}` };
  const list = every === "workday" ? DAYS.slice(1, 6) : (every === "week" ? ["monday"] : every.split(/[\s,]+/)).filter((d) => DAYS.includes(d));
  if (!list.length) return "ERROR: every = day, workday, once, or days such as monday,thursday";
  return { trigger: "week", at: hm, days: list.join(","), text: `every ${every === "workday" ? "working day" : list.join(", ")} at ${hm}` };
}

export async function schedule_task(a: Record<string, any>): Promise<ToolOutput> {
  const action = String(a.action ?? "list");
  const show = (t: Task) => `${t.id}: ${t.when} — "${t.request}" (results in ${t.folder})`;
  if (action === "list") {
    const l = tasks();
    return { text: l.length ? `${l.length} scheduled request(s):\n${l.map(show).join("\n")}` : "Nothing is scheduled." };
  }
  const node = path.join(ROOT, "bin", "node", "node.exe");
  const cli = path.join(ROOT, "cli", "nabih.mjs");
  if (action === "delete") {
    const l = tasks().filter((t) => String(a.id) === "all" || t.id === String(a.id));
    if (!l.length) return { text: `ERROR: no such task. ${tasks().length ? `There are:\n${tasks().map(show).join("\n")}` : "Nothing is scheduled."}` };
    for (const t of l) {
      if (WIN) {
        const r = await powershell("Get-ScheduledTask -TaskPath '\\Nabih\\' -TaskName $env:NABIH_ID -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false", { NABIH_ID: t.id }, 60000);
        if (r.code) return { text: `ERROR: Windows did not remove ${t.id}: ${r.err}` };
      }
      fs.rmSync(path.join(TASKS, `${t.id}.json`), { force: true });
    }
    return { text: `Removed: ${l.map(show).join("; ")}` };
  }
  if (action !== "create") return { text: "ERROR: action must be create, list or delete" };
  const request = String(a.request ?? "").trim().slice(0, 2000);
  if (!request) return { text: "ERROR: request = what Nabih must do at that time, as the user would write it." };
  const line = String(a.cron ?? "").trim() || often(String(a.every ?? "")), times = Math.min(AHEAD, Math.max(0, Math.round(Number(a.times) || 0)));
  const runs = line ? runsOf(line, times || AHEAD) : null;
  if (typeof runs === "string") return { text: runs };
  const w = runs ? { trigger: "runs", at: runs.map(local).join(";"), days: "", text: `${new Cron(line, { paused: true }).describe()!.replace(/\.$/, "")}${times ? `, ${times} time(s)` : ""} (cron ${line}), first on ${local(runs[0]).replace("T", " ").slice(0, 16)}` } : whenOf(a);
  if (typeof w === "string") return { text: w };
  if (!WIN || !fs.existsSync(node)) return { text: "ERROR: scheduled requests need Nabih installed on Windows with the Setup (not the portable version)." };
  // Not a time the user gave in this message: Nabih proposes it by itself (or a page tries to), and nothing is set without a yes.
  if ((CLI || !wanted) && !(await agreed(wanted ? "SCHEDULE this request" : "Nabih wants to come back to this by itself", `${w.text}\n${request}\nIn: ${WORK}`, false, !wanted))) return { text: "ERROR: not done: the user said no." };
  const t: Task = { id: `t${crypto.randomBytes(3).toString("hex")}`, request, folder: WORK, when: w.text, open: a.open_result !== false && !runs, made: new Date().toISOString(), ...(runs ? { cron: line, ...(times ? { times } : {}), until: runs.at(-1)!.toISOString() } : {}) };
  const file = path.join(TASKS, `${t.id}.json`);
  fs.mkdirSync(TASKS, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(t));
  const r = await register(t.id, w);
  if (r.code) {
    fs.rmSync(file, { force: true });
    return { text: `ERROR: Windows did not accept the task: ${r.err || r.out}` };
  }
  return { text: `Scheduled ${show(t)}. The computer must be on and the user signed in; if it was off, Nabih does it when it is back. A small window shows the work${t.open ? ", then the result opens" : ""}. What needs a yes (deleting, moving files, commands) is not done by itself. To stop it: "remove the task ${t.id}".` };
}
/** Windows does not read cron: it gets the next times of the line, and more of them each time Nabih starts (renewTasks). Also Nabih closed, they come. */
const AHEAD = 40;
const local = (d: Date) => { const two = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}:00`; };
const register = (id: string, w: { trigger: string; at: string; days: string }) => powershell(`
$x=New-ScheduledTaskAction -Execute $env:NABIH_EXE -Argument $env:NABIH_ARGS
if($env:NABIH_EVERY -eq 'runs'){$g=@($env:NABIH_AT -split ';' | ForEach-Object {New-ScheduledTaskTrigger -Once -At ([datetime]::Parse($_,[Globalization.CultureInfo]::InvariantCulture))})}else{
$at=[datetime]::Parse($env:NABIH_AT,[Globalization.CultureInfo]::InvariantCulture)
if($env:NABIH_EVERY -eq 'once'){$g=New-ScheduledTaskTrigger -Once -At $at}elseif($env:NABIH_EVERY -eq 'day'){$g=New-ScheduledTaskTrigger -Daily -At $at}else{$g=New-ScheduledTaskTrigger -Weekly -DaysOfWeek ($env:NABIH_DAYS -split ',') -At $at}}
$o=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskPath '\\Nabih\\' -TaskName $env:NABIH_ID -Action $x -Trigger $g -Settings $o -Force | Out-Null`,
    { NABIH_EXE: path.join(ROOT, "bin", "node", "node.exe"), NABIH_ARGS: `"${path.join(ROOT, "cli", "nabih.mjs")}" --task "${path.join(TASKS, `${id}.json`)}"`, NABIH_AT: w.at, NABIH_EVERY: w.trigger, NABIH_DAYS: w.days, NABIH_ID: id }, 60000);
/** The cron tasks that have few times left get the next ones; those done as often as asked go. A run of a task starts Nabih too, so they never run dry. */
export async function renewTasks(now = new Date(), put = register) {
  if (!WIN) return;
  for (const t of tasks().filter((x) => x.cron)) {
    if (t.times) { if (t.until && new Date(t.until).getTime() + 3 * 3600_000 < now.getTime()) await schedule_task({ action: "delete", id: t.id }); continue; }
    const half = runsOf(t.cron!, AHEAD / 2, now), all = runsOf(t.cron!, AHEAD, now);
    if (typeof half === "string" || typeof all === "string" || (t.until && new Date(t.until) > half.at(-1)!)) continue;
    if (!(await put(t.id, { trigger: "runs", at: all.map(local).join(";"), days: "" })).code) fs.writeFileSync(path.join(TASKS, `${t.id}.json`), JSON.stringify({ ...t, until: all.at(-1)!.toISOString() }));
  }
}
