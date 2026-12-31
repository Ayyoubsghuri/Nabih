import { useState } from "react";
import { ArrowUpRight, Download, FileSpreadsheet, PanelRight, FileText, Globe, Map as MapIcon } from "lucide-react";
import { ReferenceItem } from "@/src/types/chat";
import { isPreviewable, requestOpenFile } from "@/src/lib/openFile";

interface ReferencesStripProps {
  references: ReferenceItem[];
  onInspect?: () => void;
  onPreviewReference?: (ref: ReferenceItem) => void;
}

/** Files are served by the Nabih server under /files/ (work folder). */
const isLocalFile = (url: string) => url.startsWith("/files/");
const opensInTab = (url: string) => /\.(svg|html|png|jpe?g|pdf)$/i.test(decodeURIComponent(url));

function iconFor(url: string) {
  const u = decodeURIComponent(url).toLowerCase();
  if (!isLocalFile(url)) return Globe;
  if (/\.(xlsx|xls|csv)$/.test(u)) return FileSpreadsheet;
  if (/\.(svg|html|png)$/.test(u)) return MapIcon;
  return FileText;
}

export function ReferencesStrip({ references, onInspect }: ReferencesStripProps) {
  const [showAll, setShowAll] = useState(false);
  if (references.length === 0) return null;
  const allFiles = references.every((r) => isLocalFile(r.url));
  const visible = showAll ? references : references.slice(0, 4);

  return (
    <div className="mt-3 space-y-1.5">
      <div className="flex items-center justify-between text-[11px] text-subtle-foreground">
        <span className="font-medium">
          {allFiles ? "Fichiers générés · الملفات" : "References"} ·{" "}
          <span className="font-mono tabular-nums">{references.length}</span>
        </span>
        {references.length > 4 ? (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="font-medium text-accent-text hover:underline cursor-pointer"
          >
            {showAll ? "Moins" : "Tout voir"}
          </button>
        ) : (
          onInspect && (
            <button type="button" onClick={onInspect} className="font-medium text-accent-text hover:underline cursor-pointer">
              Trace
            </button>
          )
        )}
      </div>

      <div className="space-y-1.5">
        {visible.map((ref) => {
          const Icon = iconFor(ref.url);
          const local = isLocalFile(ref.url);
          const preview = isPreviewable(ref.url);
          const download = local && !opensInTab(ref.url);
          const body = (
            <>
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-surface-muted text-muted-foreground">
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <p dir="auto" className="truncate text-start font-display text-[12.5px] font-semibold text-foreground">
                  {ref.title}
                </p>
                <p dir="auto" className="truncate text-start font-mono text-[10.5px] text-subtle-foreground">
                  {ref.domain}
                </p>
              </div>
            </>
          );
          const card =
            "flex items-center gap-2.5 rounded-xl border border-border bg-surface p-2 transition-colors hover:border-border-strong hover:bg-surface-hover/50";
          if (preview) {
            // Click opens the file in the side panel; the small button downloads it.
            return (
              <div key={ref.id} className={card}>
                <button
                  type="button"
                  onClick={() => requestOpenFile(ref.url)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-start"
                  title="Afficher dans le panneau / عرض في اللوحة"
                >
                  {body}
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-subtle-foreground">
                    <PanelRight className="h-3.5 w-3.5" />
                  </span>
                </button>
                <a
                  href={ref.url}
                  download={ref.title}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-subtle-foreground hover:bg-surface-muted hover:text-foreground"
                  title="Télécharger / تحميل"
                >
                  <Download className="h-3.5 w-3.5" />
                </a>
              </div>
            );
          }
          return (
            <a
              key={ref.id}
              href={ref.url}
              target={download ? undefined : "_blank"}
              rel="noopener noreferrer"
              download={download ? ref.title : undefined}
              className={card}
              title={download ? "Télécharger / تحميل" : "Ouvrir / فتح"}
            >
              {body}
              <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-subtle-foreground">
                {download ? <Download className="h-3.5 w-3.5" /> : <ArrowUpRight className="h-3.5 w-3.5" />}
              </span>
            </a>
          );
        })}
      </div>
    </div>
  );
}
