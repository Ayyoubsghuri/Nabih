import { AudioLines, Flag, MessageSquare, Moon } from "lucide-react";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/src/components/ui/select";
import type { WorkMode, WorkspaceSettings } from "@/src/types/chat";
import { cn } from "@/src/lib/utils";

const MODES = [
  { value: "chat", label: "Chat", about: "Ask, and get a reply", icon: MessageSquare },
  { value: "goal", label: "Goal", about: "Keeps working until every item on your list is met", icon: Flag },
  { value: "night", label: "Run overnight", about: "One long task with a time limit. Nobody is asked; what needs you is listed at the end", icon: Moon },
  { value: "voice", label: "Voice conversation", about: "Speak, hear the reply, speak again (Ctrl+Shift+J)", icon: AudioLines },
] as const;
const HOURS = [1, 2, 4, 8, 12, 24];
const TOKENS = [500_000, 1_000_000, 2_000_000, 5_000_000, 0];

/** How the next request is worked on. */
export function ModeMenu({ settings, online, busy, onUpdate, onTalk }: { settings: WorkspaceSettings; online: boolean; busy: boolean; onUpdate: (p: Partial<WorkspaceSettings>) => void; onTalk: () => void }) {
  const now = MODES.find((m) => m.value === settings.mode) ?? MODES[0], Icon = now.icon, on = now.value !== "chat";
  const chip = "h-9 shrink-0 gap-1.5 rounded-full px-2.5 [&>svg:last-child]:hidden";
  return (
    <>
      <Select value={now.value} disabled={busy} onValueChange={(v) => (v === "voice" ? onTalk() : onUpdate({ mode: v as WorkMode }))}>
        <SelectTrigger aria-label="Mode" title={`${now.label}: ${now.about}`} className={cn(chip, "gap-0 [&>span:empty]:hidden", on && "border-transparent bg-white/90 text-[#111]")}>
          <Icon className="h-3.5 w-3.5 shrink-0" />
          <SelectValue>{on ? <span className="ms-1.5 hidden @min-[480px]:inline">{now.label}</span> : null}</SelectValue>
        </SelectTrigger>
        <SelectContent side="top" align="start" className="w-[310px]">
          <SelectGroup>
            {MODES.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                <div className="flex items-start gap-3 py-0.5">
                  <m.icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="flex flex-col gap-0.5">
                    <span className="font-display text-[13px] font-semibold text-foreground">{m.label}</span>
                    <span className="whitespace-normal text-[11.5px] font-normal text-subtle-foreground">{m.about}</span>
                  </div>
                </div>
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      {now.value === "night" && (
        <Select value={String(settings.nightHours)} disabled={busy} onValueChange={(v) => onUpdate({ nightHours: Number(v) })}>
          <SelectTrigger aria-label="Time limit" title="Stops after this time at the latest" className={chip}><SelectValue>{settings.nightHours} h</SelectValue></SelectTrigger>
          <SelectContent side="top" align="start">{HOURS.map((h) => <SelectItem key={h} value={String(h)}>{h === 1 ? "1 hour" : `${h} hours`}</SelectItem>)}</SelectContent>
        </Select>
      )}
      {now.value === "night" && online && (
        <Select value={String(settings.nightTokens)} disabled={busy} onValueChange={(v) => onUpdate({ nightTokens: Number(v) })}>
          <SelectTrigger aria-label="Budget" title="Budget of the online model, in tokens" className={chip}><SelectValue>{settings.nightTokens ? `${settings.nightTokens / 1e6}M` : "No budget"}</SelectValue></SelectTrigger>
          <SelectContent side="top" align="start">{TOKENS.map((t) => <SelectItem key={t} value={String(t)}>{t ? `At most ${t / 1e6} million tokens` : "No limit"}</SelectItem>)}</SelectContent>
        </Select>
      )}
    </>
  );
}
