import { useEffect, useMemo, useRef } from "react";
import { ArrowUpRight, Globe } from "lucide-react";
import { StudioFile, WorkspaceSettings } from "@/src/types/chat";
import { SendToPhone } from "@/src/components/chat/SendToPhone";
import { LiveBrowser } from "./LiveBrowser";

const dataUrl = (f: File) => new Promise<string>((done, fail) => {
  const r = new FileReader();
  r.onload = () => done(String(r.result));
  r.onerror = () => fail(new Error(`${f.name} could not be read`));
  r.readAsDataURL(f);
});

/** The slides are in a closed frame: what is typed above a slide comes here as a message, and the new slides go back the same way. */
function useSlideBoxes(file: StudioFile, settings: WorkspaceSettings, onUpdateFile: (id: string, patch: Partial<StudioFile>) => void) {
  const frame = useRef<HTMLIFrameElement>(null);
  const now = useRef({ file, settings, onUpdateFile });
  now.current = { file, settings, onUpdateFile };
  const isDeck = file.web?.kind === "pptx";
  useEffect(() => {
    if (!isDeck) return;
    const running = new Map<string, AbortController>();
    const post = (m: object) => frame.current?.contentWindow?.postMessage({ nabih: "slides", ...m }, "*");
    // The copy of a file of the user takes its place, without loading the page again.
    const shown = (s: StudioFile) => now.current.onUpdateFile(now.current.file.id, { name: s.name, web: s.web });
    const edit = async (id: string, prompt: string, files: File[]) => {
      const ctl = new AbortController();
      running.set(id, ctl);
      try {
        const { file, settings } = now.current;
        const res = await fetch("/api/slide-edit", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: ctl.signal,
          body: JSON.stringify({
            path: file.web!.path, id, prompt, files: await Promise.all(files.map(async (f) => ({ name: f.name, data: await dataUrl(f), image: f.type.startsWith("image/") }))),
            settings: { model: settings.model || "", browserTools: settings.browserTools ?? true },
          }),
        });
        if (!res.ok || !res.body) throw new Error(`Nabih did not answer (${res.status})`);
        const reader = res.body.getReader(), text = new TextDecoder();
        let rest = "", ended = false;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          rest += text.decode(value, { stream: true });
          const parts = rest.split("\n\n");
          rest = parts.pop() ?? "";
          for (const p of parts) {
            if (!p.startsWith("data: ")) continue;
            const e = JSON.parse(p.slice(6));
            if (e.type === "status") post({ id, status: e.text });
            else if (e.type === "error") (post({ id, error: e.error }), (ended = true));
            else if (e.type === "done") {
              shown(e.studio);
              post({ id, deck: e.deck, done: e.message || true, show: e.id });
              ended = true;
            }
          }
        }
        if (!ended) throw new Error("Nabih stopped before the end: try again");
      } catch (err) {
        post({ id, error: ctl.signal.aborted ? "Stopped: the slide is as before." : err instanceof Error ? err.message : String(err) });
      } finally {
        running.delete(id);
      }
    };
    const listen = async (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.nabih !== "slides") return;
      const m = e.data;
      if (m.stop) running.get(String(m.stop))?.abort();
      else if (m.undo) {
        const res = await fetch("/api/slide-undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: now.current.file.web!.path }) }).catch(() => null);
        const r = await res?.json().catch(() => null);
        if (r?.studio) shown(r.studio);
        post(r?.deck ? { deck: r.deck } : {});
      } else if (m.edit && typeof m.prompt === "string") void edit(String(m.edit), m.prompt, (Array.isArray(m.files) ? m.files : []).filter((f: unknown) => f instanceof File));
    };
    window.addEventListener("message", listen);
    return () => {
      window.removeEventListener("message", listen);
      running.forEach((c) => c.abort());
    };
  }, [isDeck, file.id, file.updatedAt]);
  // The address is read once: later changes are drawn in the page that is open.
  const src = useMemo(() => file.web?.url, [file.id, file.updatedAt]);
  return { frame, src };
}

/** A work-folder file shown in a frame: interactive 3D map, SVG map or diagram, PDF, image or text. */
export function WebPreview({ file, settings, onUpdateFile }: { file: StudioFile; settings: WorkspaceSettings; onUpdateFile: (id: string, patch: Partial<StudioFile>) => void }) {
  const web = file.web!;
  const slides = useSlideBoxes(file, settings, onUpdateFile);
  if (file.id === "browser_live" && window.nabihDesktop?.browser) return <LiveBrowser picture={web.url} />;
  const isImage = /^(svg|png|jpe?g|gif)$/i.test(web.kind);
  const isVideo = /^(mp4|webm)$/i.test(web.kind);
  const isDeck = web.kind === "pptx";
  const isHtml = isDeck || /^html?$/i.test(web.kind);
  return (
    <div className="flex h-full min-h-[480px] flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Globe className="h-4 w-4 shrink-0 text-accent-text" />
          <p className="truncate font-display text-[13px] font-semibold text-foreground" title={web.path}>
            {file.name}
          </p>
        </div>
        <span className="flex-1" />
        {/^resultats\//.test(web.path) && <SendToPhone path={web.path} />}
        <a
          href={isDeck ? `/files/${web.path.split("/").map(encodeURIComponent).join("/")}` : web.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md border border-border px-2.5 text-[11px] text-muted-foreground hover:bg-surface-hover hover:text-foreground"
        >
          <span>{isDeck ? "Open in PowerPoint" : "Open"}</span>
          <ArrowUpRight className="h-3 w-3" />
        </a>
      </div>
      <div className={`relative flex-1 overflow-hidden rounded-xl ${isImage ? "" : "border border-border bg-white"}`}>
        {isVideo ? (
          <video key={web.url} src={web.url} controls autoPlay muted playsInline className="absolute inset-0 h-full w-full bg-[#16120e] object-contain" />
        ) : isImage ? (
          <div className="h-full w-full overflow-auto">
            <img src={web.url} alt={file.name} className="mx-auto block max-w-full rounded-xl bg-white" />
          </div>
        ) : (
          <iframe
            key={file.id + file.updatedAt}
            ref={slides.frame}
            src={slides.src}
            title={file.name}
            className="absolute inset-0 h-full w-full border-0"
            {...(isHtml ? { sandbox: "allow-scripts allow-downloads allow-popups", allow: "fullscreen" } : {})}
          />
        )}
      </div>
    </div>
  );
}
