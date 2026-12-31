/** Files in the work folder that open in the File Studio side panel instead of a browser window. */
export const PREVIEWABLE = /\.(xlsx|xls|xlsm|csv|ods|docx|pptx|html|htm|svg|pdf|png|jpe?g|gif|txt|md|json|mp4|webm)$/i;

const EVENT = "nabih:open-file";

/** Path part of a work-folder URL, relative ("/files/x") or absolute on this app ("http://localhost:37321/files/x"). */
function filesPath(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url, window.location.origin);
    if (u.origin !== window.location.origin && !/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) return null;
    return u.pathname.startsWith("/files/") ? u.pathname : null;
  } catch {
    return null;
  }
}

export function isPreviewable(url: string | undefined): url is string {
  const p = filesPath(url);
  return Boolean(p && PREVIEWABLE.test(decodeURIComponent(p)));
}

/** Work-folder path of a /files/ URL. */
export function workPathOf(url: string): string {
  return decodeURIComponent((filesPath(url) ?? url).replace(/^\/files\//, ""));
}

/** Ask the app to open a work-folder file in the side panel. */
export function requestOpenFile(url: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { url } }));
}

export function onOpenFileRequest(handler: (url: string) => void): () => void {
  const listener = (e: Event) => handler((e as CustomEvent<{ url: string }>).detail.url);
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
