/** The news as a video instead of a newspaper: headline, photo, a few words and the source of each. */
import { gatherNews, clip, deck, norm, type Article, type NewsArgs, type NewsResult } from "./news.ts";
import { savePhoto, create_video } from "./video.ts";
import { rel } from "./config.ts";

const count = (n: number) => (n === 1 ? "خبر واحد" : n === 2 ? "خبران" : n <= 10 ? `${n} أخبار` : `${n} خبرا`);
const MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "ماي", "يونيو", "يوليوز", "غشت", "شتنبر", "أكتوبر", "نونبر", "دجنبر"];
const date = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** The first sentences of an article, without the headline again and without the name of the paper before them. */
function summary(a: Article, n: number) {
  const lines = a.text.split("\n").map((x) => x.trim()).filter(Boolean);
  const title = norm(a.title);
  while (lines.length > 1 && (title.includes(norm(lines[0])) || norm(lines[0]).includes(title) || lines[0].length < 30)) lines.shift();
  const text = deck(lines.join(" "), n);
  return norm(text) === title ? "" : text;
}

export async function news_video(a: NewsArgs & { title?: string; format?: string; template?: string; music?: boolean }): Promise<NewsResult> {
  const max = Math.min(18, Math.max(1, Math.trunc(Number(a.limit) || 8)));
  const g = await gatherNews(a, max, "video");
  if ("error" in g) return { text: g.error };
  const tall = a.format === "9:16" || a.format === "1:1";
  const story = (x: Article) => {
    const text = summary(x, tall ? 200 : 150);
    const photo = g.photos.get(x.id);
    // Each site name apart, so that its Latin letters do not take the day of the date with them.
    const foot = [[x.source, ...(x.also ?? []).slice(0, 2)].map((n) => `\u2068${n}\u2069`).join("، "), date(new Date(x.date))].join(" · ");
    const title = clip(x.title.replace(/\s+[-–|]\s+[^-–|]{2,30}$/, ""), 120);
    const base = { title, text, kicker: x.category === "مختلفات" ? "" : x.category, foot, duration: Math.min(9.5, Math.max(5, 2 + words(`${title} ${text}`) / 3.4)) };
    return photo ? { type: "image", image: savePhoto(x.id, photo), ...base } : { type: "text", ...base };
  };
  const sources = [...new Set(g.list.map((x) => x.source))];
  const when = g.period === "اليوم" ? `${date(new Date())} ${new Date().getFullYear()}` : g.period;
  // The photos of the cover are those of the stories shown in the middle, so that the first is still new.
  const names = g.list.filter((x) => g.photos.has(x.id)).map((x) => `news:${x.id.replace(/[^\w-]/g, "")}`);
  const covers = names.length > 3 ? [...names.slice(1), names[0]] : names;
  const scenes: any[] = [
    { type: "title", gallery: covers.slice(0, 3), title: g.title, text: `${when} · ${count(g.list.length)}`, duration: 3.5 },
    ...g.list.map(story),
    ...(g.rest.length ? [{ type: "bullets", title: "أخبار أخرى", items: g.rest.slice(0, 5).map((x) => clip(x.title, 80)), duration: 7 }] : []),
    { type: "title", gallery: covers.slice(-3).reverse(), title: g.title, text: `المصادر: ${clip(sources.map((n) => `\u2068${n}\u2069`).join("، "), 130)}`, duration: 4 },
  ];
  const r = await create_video({ filename: `${g.title.replace(/\s+/g, "_")}_${g.day}`, format: a.format, template: a.template || "news", scenes, music: a.music });
  if (!r.file) return { text: r.text };
  return {
    text: `News video saved: ${rel(r.file)} (${g.list.length} news${g.found > g.list.length ? ` of the ${g.found} found` : ""}, ${g.photos.size} with a photo, ${a.format === "9:16" ? "tall, for the phone" : a.format === "1:1" ? "square" : "wide"}, ${a.music === false ? "no sound" : "with music"}), opened in the side panel. ${g.note}\n${r.text.split("\n").slice(1).join("\n")}\n${g.shown}`,
    files: [r.file],
    web: r.web,
  };
}
