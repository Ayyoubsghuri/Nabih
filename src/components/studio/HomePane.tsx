import { FileAudio, FileSpreadsheet, FileText, FileVideo, Globe, Image, Presentation, type LucideIcon } from "lucide-react";
import type { OrbMode } from "@/src/components/brand/Orb";
import { Sticker } from "@/src/components/brand/Sticker";
import { Words } from "@/src/components/brand/Words";
import { requestOpenFile } from "@/src/lib/openFile";
import { cn } from "@/src/lib/utils";
import type { MadeFile } from "@/src/lib/madeFiles";

const STATUS: Record<OrbMode, string> = {
  idle: "Nabih is ready · جاهز",
  listening: "Nabih is listening… · يستمع",
  thinking: "Nabih is thinking… · يفكر",
  working: "Nabih is working… · ينجز",
  writing: "Nabih is writing… · يكتب",
};
const DOING: Record<OrbMode, string> = { idle: "", listening: "I am listening", thinking: "Thinking about it", working: "Working on it", writing: "Writing the answer" };

const KINDS: [RegExp, string, LucideIcon][] = [
  [/^(xlsx?|xlsm|csv|ods|tsv)$/, "Excel", FileSpreadsheet],
  [/^(docx?|docm|txt|md)$/, "Word", FileText],
  [/^pdf$/, "PDF", FileText],
  [/^pptx?$/, "Slides", Presentation],
  [/^(mp4|webm|mov)$/, "Video", FileVideo],
  [/^(mp3|wav|m4a|ogg)$/, "Audio", FileAudio],
  [/^(png|jpe?g|webp|svg|gif)$/, "Picture", Image],
  [/^html?$/, "Page", Globe],
];
function kindOf(name: string): { label: string; Icon: LucideIcon } {
  const ext = name.split(".").pop()!.toLowerCase();
  const k = KINDS.find(([re]) => re.test(ext));
  return { label: k?.[1] ?? "File", Icon: k?.[2] ?? FileText };
}
/** "today", "yesterday", the day of the week, or the date. */
function when(at: number) {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(Date.now()) - day(at)) / 86_400_000);
  if (days <= 1) return days < 1 ? `today, ${new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "yesterday";
  return new Date(at).toLocaleDateString("en-GB", days < 7 ? { weekday: "long" } : { day: "numeric", month: "long", year: "numeric" });
}

/** A file Nabih made: a click opens it on the right. */
export function MadeRow({ file, className }: { file: MadeFile; className?: string }) {
  const { label, Icon } = kindOf(file.name);
  return (
    <button type="button" onClick={() => requestOpenFile(`/files/${file.path.split("/").map(encodeURIComponent).join("/")}`)} title={file.path} className={cn("mt-1.5 flex w-full items-center gap-3 rounded-[15px] bg-surface-elevated p-2.5 text-start transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer", className)}>
      <span className="ink-tile h-9 w-9 rounded-[11px]"><Icon className="h-[17px] w-[17px]" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-[13.5px] font-semibold"><bdi>{file.name}</bdi></span>
        <span className="block text-[12px] text-muted-foreground">{when(file.at)}</span>
      </span>
      <span className="shrink-0 rounded-full bg-background px-2.5 py-1 text-[11.5px] font-semibold">{label}</span>
    </button>
  );
}

/** The main page: what Nabih made last, or what it is doing now. `online`: the provider the messages are sent to; empty when all stays on this computer. */
export function HomePane({ mode, doing, made, online, onAll }: { mode: OrbMode; doing?: string; made: MadeFile[]; online: string; onAll: () => void }) {
  const busy = mode !== "idle";
  const week = made.filter((f) => f.at > Date.now() - 7 * 86_400_000).length;
  const [count, about] = week ? [week, "This week"] : [made.length, "Until now"];
  return (
    <div className="flex min-h-full items-center justify-center px-8 py-12">
      <div className="night home-card relative w-full max-w-[470px] rounded-[28px] p-3.5 text-foreground">
        <Sticker className="absolute -top-7 -left-6 -rotate-[8deg]">{online ? "online model" : "private"}</Sticker>
        <Sticker two className="absolute -bottom-8 -right-6 -rotate-[5deg]">{online ? `with ${online}` : "on your computer"}</Sticker>
        <div className="flex min-h-[112px] flex-col justify-center px-3 pb-4 pt-2">
          <p className="text-[12.5px] text-muted-foreground" role="status">{busy || !made.length ? STATUS[mode] : about}</p>
          {busy ? (
            <Words text={doing || DOING[mode]} className="mt-1.5 line-clamp-2 pb-1 font-display text-[27px] font-medium leading-[1.12] tracking-[-0.035em]" />
          ) : made.length ? (
            <p className="mt-1 font-display text-[clamp(2.4rem,3.7vw,3.3rem)] font-medium leading-none tracking-[-0.05em] tabular-nums">
              {count} {count === 1 ? "file" : "files"} <span className="opacity-45">made</span>
            </p>
          ) : (
            <p className="mt-1.5 font-display text-[30px] font-medium leading-[1.08] tracking-[-0.04em]">Your files <span className="opacity-45">come here</span></p>
          )}
        </div>
        <div className="paper rounded-[20px] bg-surface p-2.5 text-foreground">
          <div className="flex items-center justify-between px-2 pb-2 pt-1 text-[13px]">
            <b className="font-display font-semibold">Your last files</b>
            {made.length > 0 && <button type="button" onClick={onAll} className="rounded-full px-2 py-0.5 text-[12.5px] text-muted-foreground hover:text-foreground cursor-pointer">See all</button>}
          </div>
          {made.slice(0, 3).map((f) => <MadeRow key={f.path} file={f} />)}
          {!made.length && <p className="rounded-[15px] bg-surface-elevated px-3.5 py-5 text-[13px] leading-relaxed text-muted-foreground">Ask for a report, an Excel table or a presentation. The last ones stay here, one click away.</p>}
        </div>
      </div>
    </div>
  );
}
