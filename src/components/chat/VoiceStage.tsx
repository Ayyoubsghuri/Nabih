import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { Orb } from "@/src/components/brand/Orb";
import { Words } from "@/src/components/brand/Words";

const SPEAK: Record<string, string> = { ar: "تكلم الآن، ثم اضغط على «تم»", fr: "Parlez, puis appuyez sur Terminé", en: "Speak now, then press Done" };
const DONE: Record<string, string> = { ar: "تم", fr: "Terminé", en: "Done" };

/** While the user speaks: the ball listens. */
export function VoiceStage({ level, startedAt, onClose, onDone }: { level: () => number; startedAt: number; onClose: () => void; onDone: () => void }) {
  const [seconds, setSeconds] = useState(0);
  const lang = ["ar", "fr"].find((l) => navigator.language.startsWith(l)) ?? "en";
  useEffect(() => {
    const t = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 250);
    return () => window.clearInterval(t);
  }, [startedAt]);
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
      <button type="button" onClick={onClose} className="bg-surface inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-foreground hover:text-accent-text cursor-pointer">
        <X className="h-3.5 w-3.5" />
        Cancel
      </button>
      <Orb mode="listening" level={level} className="aspect-square w-[min(74%,320px)] min-w-0 shrink" />
      <p className="text-[12px] text-muted-foreground tabular-nums" role="status">
        Nabih is listening… {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </p>
      <Words text={SPEAK[lang]} className="max-w-[19rem] font-display text-[19px] font-medium leading-snug tracking-tight text-foreground" />
      <button type="button" onClick={onDone} className="fire-button mt-1 inline-flex h-12 items-center gap-2 rounded-full px-6 text-[13.5px] font-semibold cursor-pointer">
        <Check className="h-4 w-4" />
        {DONE[lang]}
      </button>
    </div>
  );
}
