/** Listening to one sentence and reading an answer aloud: for the voice conversation of the big window, and of the small one (public/quick.js, as talk.js). */
import { fileToPcm16k } from "./audio";
import { Ear } from "./ear";
import { explainMic, followLevel, openMic } from "./mic";

/** Ends the sentence by hand: "done" sends it, "mic" begins again with the other microphone. */
export type Tap = { current: ((how: "done" | "mic") => void) | null };
/** One sentence of the user, from the microphone; null when it was closed, "mic" when another microphone was chosen. */
export async function listen(signal: AbortSignal, onLevel: (n: number) => void, tap: Tap, onDeaf: (yes: boolean) => void): Promise<File | null | "mic"> {
  const stream = await openMic();
  const end = () => stream.getTracks().forEach((t) => t.stop());
  // From the first moment, not from each new start of the recording.
  let silent = Date.now();
  try {
    while (!signal.aborted) {
      const type = ["audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks: Blob[] = [], ear = new Ear(Date.now());
      rec.ondataavailable = (e) => void (e.data.size && chunks.push(e.data));
      const how = await new Promise<string>((ok) => {
        const finish = (h: string) => { tap.current = null; stopLevel(); signal.removeEventListener("abort", gone); rec.onstop = () => ok(h); if (rec.state !== "inactive") rec.stop(); else ok(h); };
        const gone = () => finish("closed");
        const stopLevel = followLevel(stream, (peak) => { onLevel(peak); const h = ear.hear(peak, Date.now()); if (ear.began) silent = Date.now(); onDeaf(Date.now() - silent > 6000); if (h === "done" || h === "empty") finish(h); });
        signal.addEventListener("abort", gone);
        rec.start();
        tap.current = finish;
      });
      if (how === "mic") return "mic";
      if (how === "done") {
        const mime = (rec.mimeType || "audio/webm").split(";")[0];
        return new File([new Blob(chunks, { type: mime })], `voice-note-${new Date().toISOString().slice(11, 19).replace(/:/g, "-")}.${mime.includes("mp4") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm"}`, { type: mime });
      }
    }
    return null;
  } finally {
    end();
  }
}

/** Reads an answer aloud, each piece as soon as it is there. */
export async function readAloud(text: string, signal: AbortSignal, onStatus: (s: string) => void, onSound: () => void) {
  const res = await fetch("/api/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal });
  const reader = res.body!.getReader(), dec = new TextDecoder();
  let buf = "", last = Promise.resolve();
  let heard = 0;
  const play = (wav: string) => new Promise<void>((ok, no) => {
    if (signal.aborted) return ok();
    const a = new Audio(URL.createObjectURL(new Blob([Uint8Array.from(atob(wav), (c) => c.charCodeAt(0))], { type: "audio/wav" })));
    const free = () => { clearTimeout(slow); a.pause(); URL.revokeObjectURL(a.src); signal.removeEventListener("abort", over); };
    const over = () => { free(); ok(); };
    // Never silent about it: the user is told when the computer does not play the sound.
    const bad = (why: string) => { if (signal.aborted) return over(); free(); no(new Error(why)); };
    const slow = setTimeout(() => bad("the loudspeaker of this computer does not start"), 8000);
    a.onplaying = () => { clearTimeout(slow); heard++; onStatus(""); onSound(); };
    a.onended = over;
    a.onerror = () => bad(a.error?.message || "the sound could not be played");
    signal.addEventListener("abort", over);
    a.play().catch((e: Error) => bad(e.message));
  });
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? "\n" : dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines.filter((x) => x.trim())) {
      const e = JSON.parse(l) as { wav?: string; status?: string; error?: string };
      if (e.wav) { const w = e.wav; last = last.then(() => play(w)); last.catch(() => {}); }
      else if (e.status) onStatus(e.status);
      else if (e.error) throw new Error(e.error);
    }
    if (done) break;
  }
  await last;
  if (!heard && !signal.aborted) throw new Error("no sound was made");
}

/** The words of a sentence, heard on this computer. */
export async function heard(file: File, signal: AbortSignal, onStatus: (s: string) => void): Promise<string> {
  const pcm = await fileToPcm16k(file);
  if (!pcm) throw new Error("the sound could not be read");
  const res = await fetch("/api/hear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pcm }), signal });
  const reader = res.body!.getReader(), dec = new TextDecoder();
  let buf = "", text = "";
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? "\n" : dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines.filter((x) => x.trim())) {
      const e = JSON.parse(l) as { text?: string; status?: string; error?: string };
      if (e.error) throw new Error(e.error);
      if (e.status) onStatus(e.status);
      if (e.text) text = e.text;
    }
    if (done) return text.trim();
  }
}
/** The voice is fetched (once) and opened before the first answer. */
export const readyVoice = (signal: AbortSignal) => void fetch("/api/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ready: true }), signal }).then((r) => r.text()).catch(() => {});
export { explainMic };
