import { useEffect, useRef, useState } from "react";
import { Send, SkipForward, X } from "lucide-react";
import { Orb } from "@/src/components/brand/Orb";
import { fileToPcm16k } from "@/src/lib/audio";
import { explainMic, listMics, saveMic, savedMic, type MicProblem } from "@/src/lib/mic";
import { listen, readAloud, readyVoice, type Tap } from "@/src/lib/talk";
import { fileToBase64, uid } from "@/src/lib/utils";
import type { ChatAttachment } from "@/src/types/chat";

type State = "listening" | "thinking" | "voicing" | "speaking";
const SAY: Record<State, string> = { listening: "Speak, I am listening", thinking: "Working on it…", voicing: "Getting my voice ready…", speaking: "Speaking" };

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
    readyVoice(signal);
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
