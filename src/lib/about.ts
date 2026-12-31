/** What a step is about, in a few words: a file, what is searched, a site. Never a command or the text of a file. */
export function about(a: Record<string, unknown>) {
  const v = ["filename", "path", "file", "excel_path", "query", "site", "place", "title", "description", "url", "urls", "paths"].map((k) => (Array.isArray(a?.[k]) ? (a[k] as unknown[])[0] : a?.[k])).find((x) => typeof x === "string" && x.trim()) as string | undefined;
  return (v && !/\s/.test(v) ? v.replace(/^https?:\/\/(?:www\.)?([^/]+).*$/, "$1").split(/[\\/]/).pop()! : v ?? "").slice(0, 80);
}
