import { useEffect, useRef, useState } from "react";
import { SkipForward, X } from "lucide-react";
import { Orb } from "@/src/components/brand/Orb";
import { fileToPcm16k } from "@/src/lib/audio";
import { Ear } from "@/src/lib/ear";
import { explainMic, followLevel, openMic, type MicProblem } from "@/src/lib/mic";
import { fileToBase64, uid } from "@/src/lib/utils";
import type { ChatAttachment } from "@/src/types/chat";

type State = "listening" | "thinking" | "speaking";
const SAY: Record<State, string> = { listening: "Speak, I am listening", thinking: "Working on it…", speaking: "Speaking" };

/** One sentence of the user, from the microphone; null when it was closed. */
async function listen(signal: AbortSignal, onLevel: (n: number) => void): Promise<File | null> {
  const stream = await openMic();
  const end = () => stream.getTracks().forEach((t) => t.stop());
  try {
    while (!signal.aborted) {
      const type = ["audio/webm;codecs=opus", "audio/webm"].find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined), chunks: Blob[] = [], ear = new Ear(Date.now());
      rec.ondataavailable = (e) => void (e.data.size && chunks.push(e.data));
      const how = await new Promise<string>((ok) => {
        const finish = (h: string) => { stopLevel(); signal.removeEventListener("abort", gone); rec.onstop = () => ok(h); if (rec.state !== "inactive") rec.stop(); else ok(h); };
        const gone = () => finish("closed");
        const stopLevel = followLevel(stream, (peak) => { onLevel(peak); const h = ear.hear(peak, Date.now()); if (h === "done" || h === "empty") finish(h); });
        signal.addEventListener("abort", gone);
        rec.start();
      });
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
async function readAloud(text: string, signal: AbortSignal, onStatus: (s: string) => void) {
  const res = await fetch("/api/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal });
  const reader = res.body!.getReader(), dec = new TextDecoder();
  let buf = "", last = Promise.resolve();
  const play = (wav: string) => new Promise<void>((ok) => {
    if (signal.aborted) return ok();
    const a = new Audio(URL.createObjectURL(new Blob([Uint8Array.from(atob(wav), (c) => c.charCodeAt(0))], { type: "audio/wav" })));
    const over = () => { a.pause(); URL.revokeObjectURL(a.src); signal.removeEventListener("abort", over); ok(); };
    a.onended = a.onerror = over;
    signal.addEventListener("abort", over);
    onStatus("");
    a.play().catch(over);
  });
  for (;;) {
    const { done, value } = await reader.read();
    buf += done ? "\n" : dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines.filter((x) => x.trim())) {
      const e = JSON.parse(l) as { wav?: string; status?: string; error?: string };
      if (e.wav) { const w = e.wav; last = last.then(() => play(w)); }
      else if (e.status) onStatus(e.status);
      else if (e.error) throw new Error(e.error);
    }
    if (done) break;
  }
  await last;
}

/** Speak, hear the reply, speak again. Nothing of the sound leaves the computer. */
export function VoiceTalk({ send, stop, question, onClose }: { send: (a: ChatAttachment) => Promise<string>; stop: () => void; /** Nabih waits for a yes, in its own window. */ question: boolean; onClose: () => void }) {
  const [state, setState] = useState<State>("listening"), [note, setNote] = useState(""), [answer, setAnswer] = useState(""), [problem, setProblem] = useState<MicProblem | null>(null);
  const level = useRef(0), skip = useRef<AbortController | null>(null), now = useRef({ send, stop, onClose, question });
  now.current = { send, stop, onClose, question };
  useEffect(() => {
    const ctl = new AbortController(), { signal } = ctl;
    let working = false;
    void (async () => {
      while (!signal.aborted) {
        setState("listening"), setNote("");
        let file: File | null = null;
        try {
          file = await listen(signal, (n) => (level.current = n));
        } catch (e) {
          if (!signal.aborted) setProblem(await explainMic(e));
          return;
        }
        level.current = 0;
        if (!file || signal.aborted) return;
        setState("thinking");
        const [{ data, dataUrl }, pcm] = await Promise.all([fileToBase64(file), fileToPcm16k(file)]);
        if (signal.aborted) return;
        working = true;
        const said = await now.current.send({ id: uid("att"), name: file.name, kind: "audio", mimeType: file.type, size: file.size, data, previewUrl: dataUrl, ...(pcm ? { pcm } : {}) }).catch(() => "");
        working = false;
        if (signal.aborted) return;
        if (!said.trim()) { setAnswer(""); setNote("No answer came. The chat shows why; speak again."); await new Promise((r) => setTimeout(r, 2500)); continue; }
        setAnswer(said), setState("speaking");
        const mine = (skip.current = new AbortController()), both = AbortSignal.any([signal, mine.signal]);
        try {
          await readAloud(said, both, setNote);
        } catch (e) {
          // The answer stays on the screen: it can be read.
          if (!both.aborted) { setNote(`It could not be read aloud: ${(e as Error).message}`); await new Promise((r) => setTimeout(r, 5000)); }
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
      {(problem || note) && <p className="max-w-[26rem] text-[12.5px] text-muted-foreground">{problem?.text ?? note}</p>}
      {answer && !problem && <p dir="auto" className="relay-scroll max-h-[30%] max-w-[32rem] overflow-y-auto text-[14px] leading-relaxed text-foreground">{answer}</p>}
      <div className="flex items-center gap-2">
        {problem?.settings && window.nabihDesktop?.mic && <button type="button" onClick={() => window.nabihDesktop?.mic?.openSettings()} className="h-11 rounded-full bg-surface px-5 text-[13px] font-medium cursor-pointer">Open microphone settings</button>}
        {state === "speaking" && <button type="button" onClick={() => skip.current?.abort()} className="bg-surface inline-flex h-11 items-center gap-2 rounded-full px-5 text-[13px] font-medium text-foreground cursor-pointer"><SkipForward className="h-4 w-4" />Speak now</button>}
        <button type="button" onClick={onClose} className="fire-button inline-flex h-11 items-center gap-2 rounded-full px-5 text-[13px] font-semibold cursor-pointer"><X className="h-4 w-4" />End (Esc)</button>
      </div>
    </div>
  );
}
