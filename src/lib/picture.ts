/** The address of a picture written in a text: a file of the work folder is written "resultats/x.png", or "x.png" alone. */
export function pictureUrl(src: string): string {
  if (/^(?:https?:|data:|blob:|\/)/i.test(src)) return src.replace(/^\/(resultats|uploads)\//, "/files/$1/");
  let name = src;
  try { name = decodeURIComponent(src); } catch { /* a "%" of its own */ }
  return `/files/${name.split("/").map(encodeURIComponent).join("/")}`;
}
/** "![A chart](my chart (2).png)": names with spaces are no address for Markdown, the line would be shown as it is written. */
export const pictureLinks = (md: string): string => md.replace(/!\[([^\]\n]*)\]\((?!https?:|data:|<)([^\n]*?\.(?:png|jpe?g|gif|svg|webp)(?:\?[^\s)]*)?)\)/gi, (m, alt: string, src: string) => (/[\s()]/.test(src) ? `![${alt}](${src.replace(/\s/g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29")})` : m));
