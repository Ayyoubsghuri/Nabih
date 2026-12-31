import { useEffect, useRef, useState } from "react";
import { Send, SkipForward, X } from "lucide-react";
import { Orb } from "@/src/components/brand/Orb";
import { fileToPcm16k } from "@/src/lib/audio";
import { Ear } from "@/src/lib/ear";
import { explainMic, followLevel, listMics, openMic, saveMic, savedMic, type MicProblem } from "@/src/lib/mic";
import { fileToBase64, uid } from "@/src/lib/utils";
import type { ChatAttachment } from "@/src/types/chat";

type State = "listening" | "thinking" | "voicing" | "speaking";
const SAY: Record<State, string> = { listening: "Speak, I am listening", thinking: "Working on it…", voicing: "Getting my voice ready…", speaking: "Speaking" };

/** Ends the sentence by hand: "done" sends it, "mic" begins again with the other microphone. */
type Tap = { current: ((how: "done" | "mic") => void) | null };
/** One sentence of the user, from the microphone; null when it was closed, "mic" when another microphone was chosen. */
async function listen(signal: AbortSignal, onLevel: (n: number) => void, tap: Tap, onDeaf: (yes: boolean) => void): Promise<File | null | "mic"> {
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
async function readAloud(text: string, signal: AbortSignal, onStatus: (s: string) => void, onSound: () => void) {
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

/** Speak, hear the reply, speak again. Nothing of the sound leaves the computer. */
export function VoiceTalk({ send, stop, question, doing, onClose }: { send: (a: ChatAttachment) => Promise<string>; stop: () => void; /** Nabih waits for a yes, in its own window. */ question: boolean; /** What is being done with what was said (the voice model is fetched the first time). */ doing: string; onClose: () => void }) {
  const [state, setState] = useState<State>("listening"), [note, setNote] = useState(""), [answer, setAnswer] = useState(""), [problem, setProblem] = useState<MicProblem | null>(null);
  const [mute, setMute] = useState("");
  const [deaf, setDeaf] = useState(false), [mics, setMics] = useState<Array<{ id: string; label: string }>>([]), tap: Tap = useRef(null);
  const level = useRef(0), skip = useRef<AbortController | null>(null), now = useRef({ send, stop, onClose, question });
  now.current = { send, stop, onClose, question };
  useEffect(() => {
    const ctl = new AbortController(), { signal } = ctl;
    let working = false;
    // The voice is fetched (once) and opened now, not after the first answer.
    void fetch("/api/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ready: true }), signal }).then((r) => r.text()).catch(() => {});
    void (async () => {
      while (!signal.aborted) {
        setState("listening"), setNote("");
        let file: File | null | "mic" = null;
        try {
          file = await listen(signal, (n) => (level.current = n), tap, (yes) => { setDeaf(yes); if (yes) void listMics().then((m) => setMics((was) => (was.length === m.length ? was : m))); });
        } catch (e) {
          if (!signal.aborted) setProblem(await explainMic(e));
          return;
        }
        level.current = 0;
        setDeaf(false);
        if (file === "mic") continue;
        if (!file || signal.aborted) return;
        setState("thinking");
        const [{ data, dataUrl }, pcm] = await Promise.all([fileToBase64(file), fileToPcm16k(file)]);
        if (signal.aborted) return;
        working = true;
        const said = await now.current.send({ id: uid("att"), name: file.name, kind: "audio", mimeType: file.type, size: file.size, data, previewUrl: dataUrl, ...(pcm ? { pcm } : {}) }).catch(() => "");
        working = false;
        if (signal.aborted) return;
        if (!said.trim()) { setAnswer(""); setNote("No answer came. The chat shows why; speak again."); await new Promise((r) => setTimeout(r, 2500)); continue; }
        setAnswer(said), setMute(""), setState("voicing");
        const mine = (skip.current = new AbortController()), both = AbortSignal.any([signal, mine.signal]);
        try {
          await readAloud(said, both, setNote, () => setState("speaking"));
        } catch (e) {
          // The answer stays on the screen: it can be read.
          if (!both.aborted) setMute(`I could not say it aloud: ${(e as Error).message}`);
        }
      }
    })();
    const key = (e: KeyboardEvent) => e.key === "Escape" && !now.current.question && now.current.onClose();
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      ctl.abort();
      if (working) now.current.stop();
    };
  }, []);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 py-5 text-center" data-talk={state}>
      <Orb mode={state === "listening" ? "listening" : "thinking"} level={() => level.current} className="aspect-square w-[min(64%,260px)] min-w-0 shrink" />
      <p className="font-display text-[19px] font-medium tracking-tight text-foreground" role="status">{problem ? "The microphone does not work" : question ? "Nabih asks you something" : SAY[state]}</p>
      {(problem || note || deaf || (state === "thinking" && doing)) && <p className="max-w-[26rem] text-[12.5px] text-muted-foreground" data-deaf={deaf || undefined}>{problem?.text ?? (note || (deaf ? "I hear nothing. Speak closer, or choose another microphone:" : doing))}</p>}
      {deaf && !problem && mics.length > 0 && (
        <select aria-label="Microphone" value={mics.some((m) => m.id === savedMic()) ? savedMic() : mics[0].id} onChange={(e) => { saveMic(e.target.value); tap.current?.("mic"); }} className="bg-surface h-9 max-w-[16rem] rounded-full px-3 text-[12.5px] text-foreground">
          {mics.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
      )}
      {mute && !problem && <p role="alert" className="max-w-[26rem] text-[12.5px] text-destructive">{mute}</p>}
      {answer && !problem && <p dir="auto" className="relay-scroll max-h-[30%] max-w-[32rem] overflow-y-auto text-[14px] leading-relaxed text-foreground">{answer}</p>}
      <div className="flex items-center gap-2">
        {problem?.settings && window.nabihDesktop?.mic && <button type="button" onClick={() => window.nabihDesktop?.mic?.openSettings()} className="h-11 rounded-full bg-surface px-5 text-[13px] font-medium cursor-pointer">Open microphone settings</button>}
        {state === "listening" && !problem && <button type="button" onClick={() => tap.current?.("done")} className="bg-surface inline-flex h-11 items-center gap-2 rounded-full px-5 text-[13px] font-medium text-foreground cursor-pointer"><Send className="h-4 w-4" />Send now</button>}
        {(state === "speaking" || state === "voicing") && <button type="button" onClick={() => skip.current?.abort()} className="bg-surface inline-flex h-11 items-center gap-2 rounded-full px-5 text-[13px] font-medium text-foreground cursor-pointer"><SkipForward className="h-4 w-4" />Speak now</button>}
        <button type="button" onClick={onClose} className="fire-button inline-flex h-11 items-center gap-2 rounded-full px-5 text-[13px] font-semibold cursor-pointer"><X className="h-4 w-4" />End (Esc)</button>
      </div>
    </div>
  );
}
