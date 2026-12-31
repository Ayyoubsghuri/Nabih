/** Downloads the Darija speech model and transcribes the sample published with it (used by the Windows build). */
import { llamaServer } from "../server/darija.ts";
import { transcribePcm } from "../server/transcribe.ts";

if (!llamaServer()) throw new Error("no speech engine in bin/llama");
const wav = Buffer.from(await (await fetch("https://huggingface.co/fihriaLab/fihrIA-ASR-1.7B-GGUF/resolve/main/sample.wav")).arrayBuffer());
const pcm = wav.subarray(wav.indexOf("data") + 8).toString("base64"); // 16 kHz mono, 16 bits
const t = Date.now();
const r = await transcribePcm(pcm, (s) => console.log(s));
console.log(`${r.text}  (${r.seconds} s of speech, ${Date.now() - t} ms)`);
if (!/ديالي طاح/.test(r.text)) throw new Error("the transcript is wrong");
process.exit(0);
