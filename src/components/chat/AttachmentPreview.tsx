import { useState } from "react";
import { FileText, Film, Music, X, ZoomIn } from "lucide-react";
import { ChatAttachment } from "@/src/types/chat";
import { formatBytes } from "@/src/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";

interface AttachmentPreviewProps {
  attachments: ChatAttachment[];
  onRemove?: (id: string) => void;
  editable?: boolean;
}

export function AttachmentPreview({
  attachments,
  onRemove,
  editable = false,
}: AttachmentPreviewProps) {
  const [lightbox, setLightbox] = useState<ChatAttachment | null>(null);

  if (!attachments || attachments.length === 0) return null;

  return (
    <>
      <div className="flex min-w-0 max-w-full flex-wrap gap-2.5">
        {attachments.map((att) => {
          const mediaSrc =
            att.previewUrl || `data:${att.mimeType};base64,${att.data}`;

          if (att.kind === "image") {
            return (
              <div
                key={att.id}
                className="group relative overflow-hidden rounded-lg border border-border bg-surface-muted"
              >
                <button
                  type="button"
                  onClick={() => setLightbox(att)}
                  className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                  aria-label={`View image ${att.name}`}
                >
                  <img
                    src={mediaSrc}
                    alt={att.name}
                    referrerPolicy="no-referrer"
                    className={
                      editable
                        ? "h-20 w-28 object-cover"
                        : "max-h-56 max-w-xs object-cover sm:max-w-sm"
                    }
                  />
                  {!editable && (
                    <span className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-md bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100">
                      <ZoomIn className="h-3.5 w-3.5" />
                    </span>
                  )}
                </button>
                {editable && onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(att.id)}
                    className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/70 text-white transition-colors hover:bg-black cursor-pointer"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          }

          if (att.kind === "video") {
            return (
              <div
                key={att.id}
                className="relative overflow-hidden rounded-lg border border-border bg-surface"
              >
                {editable ? (
                  <div className="flex h-20 w-44 items-center gap-2.5 px-3">
                    <Film className="h-5 w-5 shrink-0 text-accent-text" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">
                        {att.name}
                      </p>
                      <p className="font-mono text-[11px] text-subtle-foreground tabular-nums">
                        Video · {formatBytes(att.size)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <video
                    src={mediaSrc}
                    controls
                    className="max-h-60 max-w-sm bg-black"
                  />
                )}
                {editable && onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(att.id)}
                    className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-surface-muted text-foreground hover:bg-surface-hover cursor-pointer"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          }

          if (att.kind === "audio") {
            return (
              <div
                key={att.id}
                className="relative flex w-[320px] min-w-0 max-w-full flex-col gap-1.5 rounded-lg border border-border bg-surface px-3 py-2"
              >
                <div className={`flex min-w-0 items-center gap-2 ${editable ? "pr-5" : ""}`}>
                  <Music className="h-4 w-4 shrink-0 text-accent-text" />
                  <span dir="auto" title={att.name} className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                    {att.name}
                  </span>
                  <span className="font-mono text-[11px] text-subtle-foreground tabular-nums whitespace-nowrap">
                    {formatBytes(att.size)}
                  </span>
                </div>
                {!editable && (att.previewUrl || att.data) && (
                  <audio src={mediaSrc} controls className="h-8 w-full min-w-0" />
                )}
                {editable && onRemove && (
                  <button
                    type="button"
                    onClick={() => onRemove(att.id)}
                    className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-surface-muted text-foreground hover:bg-surface-hover cursor-pointer"
                    aria-label={`Remove ${att.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          }

          return (
            <div
              key={att.id}
              className="relative flex items-center gap-2.5 rounded-lg border border-border bg-surface px-3 py-2 pr-8"
            >
              <FileText className="h-4 w-4 shrink-0 text-accent-text" />
              <div className="min-w-0">
                <p className="max-w-[180px] truncate text-xs font-medium text-foreground">
                  {att.name}
                </p>
                <p className="font-mono text-[11px] text-subtle-foreground tabular-nums">
                  {formatBytes(att.size)}
                </p>
              </div>
              {editable && onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(att.id)}
                  className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-full bg-surface-muted text-foreground hover:bg-surface-hover cursor-pointer"
                  aria-label={`Remove ${att.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      <Dialog open={Boolean(lightbox)} onOpenChange={(open) => !open && setLightbox(null)}>
        <DialogContent className="max-w-4xl p-3">
          {lightbox && (
            <>
              <div className="mb-2 px-1">
                <DialogTitle className="truncate text-sm">{lightbox.name}</DialogTitle>
                <DialogDescription className="font-mono text-xs tabular-nums">
                  {lightbox.mimeType} · {formatBytes(lightbox.size)}
                </DialogDescription>
              </div>
              <div className="overflow-hidden rounded-lg border border-border bg-surface-muted">
                <img
                  src={lightbox.previewUrl || `data:${lightbox.mimeType};base64,${lightbox.data}`}
                  alt={lightbox.name}
                  referrerPolicy="no-referrer"
                  className="max-h-[75vh] w-full object-contain"
                />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
