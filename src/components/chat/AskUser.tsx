import { Button } from "@/src/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/src/components/ui/dialog";

export interface Asked { id: string; conv: string; title: string; detail: string; danger?: boolean; always?: string; choices?: string[] }

/** Nabih asks before it goes on: the work waits for the answer. Closing the window of the question means no. */
export function AskUser({ asked, onAnswer }: { asked: Asked | undefined; onAnswer: (a: Asked, ok: boolean, always?: boolean, text?: string) => void }) {
  if (!asked) return null;
  return (
    <Dialog open onOpenChange={(o) => !o && onAnswer(asked, false)}>
      <DialogContent className="max-w-2xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogTitle dir="auto">{asked.title}</DialogTitle>
        <DialogDescription>Nabih asks before it goes on.</DialogDescription>
        {asked.detail && <pre dir="auto" className="mt-3 max-h-[50vh] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-surface-muted p-3 font-mono text-[11px] leading-relaxed text-foreground">{asked.detail}</pre>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => onAnswer(asked, false)}>{asked.choices?.length ? "Cancel" : "No"}</Button>
          {asked.always && !asked.danger && <Button variant="outline" size="sm" onClick={() => onAnswer(asked, true, true)}>Yes, until Nabih is closed</Button>}
          {asked.choices?.length ? asked.choices.map((c) => <Button key={c} size="sm" dir="auto" onClick={() => onAnswer(asked, true, false, c)}>{c}</Button>) : <Button size="sm" onClick={() => onAnswer(asked, true)}>Yes</Button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
