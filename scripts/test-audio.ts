/** Sound, as the app does it: a voice of Pocket TTS, a change with ffmpeg, then what is said is written back. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nabih صوت "));
process.env.NABIH_WORK_DIR = dir;
process.env.NABIH_APPS_DIR = path.join(dir, "apps");
const { executeTool } = await import("../server/tools.ts");
const go = async (name: string, args: Record<string, unknown>) => {
  const t = Date.now();
  const r = await executeTool(name, args);
  console.log(`${name} (${((Date.now() - t) / 1000).toFixed(0)} s): ${r.text}`);
  if (!r.ok) throw new Error(`${name} failed`);
  return r.text;
};
const expect = (text: string, re: RegExp) => {
  if (!re.test(text)) throw new Error(`expected ${re}`);
};
expect(await go("speak", { text: "Bonjour, le budget est validé et les travaux commencent lundi.", play: false, filename: "réunion.mp3" }), /Pocket TTS/);
await go("speak", { text: "Good morning. The report is ready.", language: "en", play: false, filename: "en" });
await go("edit_audio", { action: "join", paths: ["resultats/réunion.mp3", "resultats/en.wav"], filename: "both.m4a" });
expect(await go("transcribe_audio", { paths: ["resultats/réunion.mp3"], save_as: "srt" }), /budget est valid/i);
// Darija mixed with French, the sample of fihrIA.
fs.mkdirSync(path.join(dir, "uploads"), { recursive: true });
fs.writeFileSync(path.join(dir, "uploads", "darija.wav"), Buffer.from(await (await fetch("https://huggingface.co/fihriaLab/fihrIA-ASR-1.7B-GGUF/resolve/main/sample.wav")).arrayBuffer()));
expect(await go("transcribe_audio", { paths: ["uploads/darija.wav"] }), /ديالي طاح/);
// An Arabic text sent as French: an Arabic voice reads it all the same, with its amount.
expect(await go("speak", { text: "أتقدم إليكم بهذا الطلب قصد الزيادة في الأجر. المبلغ هو 3500 درهم.", language: "fr", voice: "estelle", play: false, filename: "طلب" }), /VoxCPM2/);
const letter = await go("transcribe_audio", { paths: ["resultats/طلب.wav"] });
// Every word of it is heard. "قصد الزيادة" and "قصد زيادة" sound the same but for the length of one z: "ال" is not counted.
const plain = (t: string) => t.replace(/[أإآ]/g, "ا").replace(/(^|[^\p{L}])(ال|بال|لل)(?=\p{L}{3})/gu, "$1");
for (const w of ["أتقدم", "إليكم", "بهذا", "الطلب", "قصد", "الزيادة", "الأجر", "المبلغ", "درهم"]) expect(plain(letter), new RegExp(plain(w)));
expect(letter, /3500|آلاف/);
// Both languages in one recording: none is lost.
await go("edit_audio", { action: "join", paths: ["resultats/réunion.mp3", "uploads/darija.wav", "resultats/en.wav", "resultats/réunion.mp3"], filename: "mixed.wav" });
const mixed = await go("transcribe_audio", { paths: ["resultats/mixed.wav"] });
for (const re of [/french and darija/, /budget est valid[^]*budget est valid/i, /طاح/]) expect(mixed, re);
// Heard while it is made: the first piece is there long before the end. All of it is in the file.
const long = "Le budget de la commune est validé et les travaux de la route commencent lundi matin. ".repeat(6), waves = (n: string) => fs.statSync(path.join(dir, "resultats", n)).size;
let early = 0;
const heard = await executeTool("speak", { text: long, filename: "long" }, undefined, (t) => { if (/you are hearing it/.test(t)) early++; });
console.log(`heard early: ${early} times; ${heard.text}`);
if (!heard.ok || early < 2 || waves("long.wav") < 24000 * 2 * 15) throw new Error("not heard while it is made");
await go("speak", { stop: true });
// Stopped by the user after its first passage: the voice stops, and what is said is kept.
const stop = new AbortController(), t0 = Date.now();
const cut = await executeTool("speak", { text: "أتقدم إليكم بهذا الطلب قصد الزيادة في الأجر، وأنا رهن إشارتكم لكل المعلومات التي ترونها ضرورية في هذا الموضوع. ".repeat(8), filename: "قطع" }, stop.signal, (t) => { if (/you are hearing it/.test(t)) stop.abort(); });
console.log(`stopped after ${((Date.now() - t0) / 1000).toFixed(0)} s: ${cut.text}`);
if (!/^Stopped/.test(cut.text) || waves("قطع.wav") > 48000 * 2 * 40) throw new Error("the voice did not stop");
if (!fs.existsSync(path.join(dir, "resultats", "réunion.srt"))) throw new Error("no subtitles");
console.log("sound: all right");
process.exit(0);
