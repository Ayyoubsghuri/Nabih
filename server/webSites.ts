/** Tools for what people ask most of the web: YouTube, and live figures (weather, exchange rates, prayer times, places, encyclopedia). */
import { BrowserResult, FENCE, FENCE_END, evaluate, goTo, openPage, picture, report, sleep, withDriver } from "./browser.ts";
import { upTo } from "./room.ts";
import { flat } from "./webRead.ts";

const num = (v: unknown, d: number, max: number) => Math.min(max, Math.max(0, v === undefined || v === null || v === "" ? d : Math.trunc(Number(v)) || 0));

/** Helpers run in a YouTube page. */
const YT = String.raw`
  const find = (o, key, out = [], max = 500) => { const go = (x) => { if (!x || typeof x !== 'object' || out.length >= max) return; if (Array.isArray(x)) { x.forEach(go); return; } for (const k in x) { if (k === key) out.push(x[k]); else go(x[k]); } }; go(o); return out; };
  const txt = (t) => !t ? '' : typeof t === 'string' ? t : t.simpleText || t.content || (t.runs || []).map((r) => r.text).join('') || '';
  const data = () => window.ytInitialData || {};
  const videosOf = (o) => [...find(o, 'videoRenderer'), ...find(o, 'gridVideoRenderer'), ...find(o, 'compactVideoRenderer')].map((v) => ({ id: v.videoId, title: txt(v.title), channel: txt(v.ownerText || v.longBylineText || v.shortBylineText), views: txt(v.viewCountText || v.shortViewCountText), date: txt(v.publishedTimeText), length: txt(v.lengthText) }));
  const videos = () => { const a = videosOf(data());
    if (!a.length) for (const l of find(data(), 'lockupViewModel')) { const m = l.metadata && l.metadata.lockupMetadataViewModel; if (l.contentId && m && /VIDEO/.test(l.contentType || 'VIDEO')) { const p = find(m, 'text').map(txt).filter(Boolean); a.push({ id: l.contentId, title: txt(m.title), channel: '', views: p.find((x) => /\d/.test(x) && /view|vue|مشاهد/i.test(x)) || '', date: p.find((x) => /ago|il y a|منذ|قبل/i.test(x)) || '', length: '' }); } }
    if (!a.length) for (const l of document.querySelectorAll('a#video-title, a#video-title-link, h3 a[href*="/watch?v="]')) a.push({ id: new URL(l.href).searchParams.get('v'), title: (l.title || l.innerText).trim(), channel: '', views: '', date: '', length: '' });
    const s = new Set(); return a.filter((v) => v.id && v.title && !s.has(v.id) && s.add(v.id)); };
`;

interface Video { id: string; title: string; channel: string; views: string; date: string; length: string }

/** The next pages of a search, asked from YouTube as its own page does when one scrolls. */
const MORE = (want: number, pages: number) => `(async () => { ${YT}
  const out = videos(), seen = new Set(out.map((v) => v.id));
  try {
    const cfg = window.ytcfg, get = (k) => cfg && (cfg.get ? cfg.get(k) : (cfg.data_ || {})[k]);
    const next = (o) => (find(find(o, 'continuationItemRenderer'), 'continuationCommand')[0] || {}).token;
    let token = next((data().contents || {}).twoColumnSearchResultsRenderer || {});
    for (let i = 0; token && out.length < ${want} && i < ${pages}; i++) {
      const r = await fetch('/youtubei/v1/search?prettyPrint=false', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context: get('INNERTUBE_CONTEXT'), continuation: token }), signal: AbortSignal.timeout(8000) });
      const j = await r.json(), before = out.length;
      for (const v of videosOf(j)) if (v.id && v.title && !seen.has(v.id)) { seen.add(v.id); out.push(v); }
      if (out.length === before) break;
      token = next(j);
    }
  } catch {}
  return out; })()`;

/** The videos played since Nabih started: "another one" is never one of them. */
const played = new Set<string>(), playedSongs = new Set<string>();
/** The song of a video, whatever the version: "The Weeknd - Less Than Zero (Official Lyric Video)" and "Less Than Zero - The Weeknd (Lyrics)" → "less than zero". */
export function songOf(title: string, artist = ""): string {
  const bare = title.replace(/[([{【].*?[)\]}】]/g, " ").replace(/\b(official|officiel|lyrics?|audio|video|clip|hd|hq|4k|visuali[sz]er)\b/gi, " ").replace(/\s(ft|feat)\.?\s.*$/i, " ");
  const clean = (x: string) => flat(x).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const who = clean(artist).split(" ").filter((w) => w.length > 2 && !/^(vevo|topic|the|music|songs?)$/.test(w)).map((w) => w.replace(/vevo$/, ""));
  const parts = bare.split(/\s[-–—|:]\s|\s*\|\s*/).map(clean).filter(Boolean);
  const names = parts.filter((p) => !who.some((w) => p.split(" ").includes(w)));
  return (names.length && names.length < parts.length ? names[0] : parts[1] ?? parts[0]) || clean(title);
}
/** The songs already played, for the model. */
export const playedNames = () => [...playedSongs].slice(-15);

const idOf = (u: string) => /(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([\w-]{11})/.exec(u)?.[1] ?? "";

const INFO = `(() => { ${YT}
  const mp = document.querySelector('#movie_player'), live = mp && mp.getPlayerResponse ? mp.getPlayerResponse() : null, p = live && live.videoDetails ? live : window.ytInitialPlayerResponse || {}, v = p.videoDetails || {}, m = (p.microformat && p.microformat.playerMicroformatRenderer) || {};
  const el = (q) => { const e = document.querySelector(q); return e ? (e.innerText || e.content || '').trim() : ''; };
  const like = document.querySelector('like-button-view-model button, #segmented-like-button button, ytd-toggle-button-renderer button');
  const likes = ((like && like.getAttribute('aria-label')) || '').match(/\\d[\\d\\s.,\\u00a0\\u202f]*/);
  return { title: v.title || el('h1.ytd-watch-metadata') || el('meta[name=title]') || document.title.replace(/ - YouTube$/, ''), channel: v.author || el('ytd-channel-name a'), views: v.viewCount || '', likes: likes ? likes[0].trim() : '', date: (m.publishDate || m.uploadDate || el('meta[itemprop=datePublished]')).slice(0, 10), seconds: Number(v.lengthSeconds) || 0, category: m.category || '', keywords: (v.keywords || []).slice(0, 15).join(', '), subscribers: el('#owner-sub-count'), description: v.shortDescription || el('meta[name=description]') }; })()`;

/** The comments: asked from YouTube as its own page does, else read on the page by scrolling to them. */
const COMMENTS = (n: number) => `(async () => { ${YT}
  const out = [];
  try {
    const cfg = window.ytcfg, get = (k) => cfg && (cfg.get ? cfg.get(k) : (cfg.data_ || {})[k]);
    const sec = find(data(), 'itemSectionRenderer').find((s) => /comment/.test(s.sectionIdentifier || s.targetId || ''));
    let token = sec && (find(sec, 'continuationCommand')[0] || {}).token;
    for (let i = 0; token && out.length < ${n} && i < 30; i++) {
      const r = await fetch('/youtubei/v1/next?prettyPrint=false', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ context: get('INNERTUBE_CONTEXT'), continuation: token }), signal: AbortSignal.timeout(12000) });
      const j = await r.json(), before = out.length;
      for (const c of find(j, 'commentEntityPayload')) { const p = c.properties || {}, t = c.toolbar || {}; if (p.content) out.push([(c.author || {}).displayName || '', txt(p.content), String(t.likeCountNotliked || '0').trim() || '0', p.publishedTime || '', String(t.replyCount || '0').trim() || '0']); }
      if (out.length === before) for (const c of find(j, 'commentRenderer')) out.push([txt(c.authorText), txt(c.contentText), txt(c.voteCount) || '0', txt(c.publishedTimeText), String(c.replyCount || 0)]);
      if (out.length === before) break;
      const items = find(j, 'continuationItems').pop() || [];
      token = (find(items.filter((x) => x.continuationItemRenderer), 'continuationCommand')[0] || {}).token;
    }
  } catch {}
  return out.slice(0, ${n}); })()`;

const SHOWN = `(() => [...document.querySelectorAll('ytd-comment-thread-renderer')].map((c) => { const t = (q) => { const e = c.querySelector(q); return e ? e.innerText.trim() : ''; }; return [t('#author-text'), t('#content-text'), t('#vote-count-middle') || '0', t('#published-time-text'), (t('#more-replies').match(/\\d+/) || ['0'])[0]]; }).filter((r) => r[1]))()`;

const clock = (s: number) => (s ? `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor((s % 3600) / 60)).padStart(s >= 3600 ? 2 : 1, "0")}:${String(s % 60).padStart(2, "0")}` : "");

export async function youtube(a: Record<string, any>): Promise<BrowserResult> {
  const asked = String(a.action ?? "").toLowerCase();
  const query = String(a.query ?? "").trim();
  let url = String(a.url ?? "").trim() || (/youtu\.?be/.test(query) ? query : "");
  const action = /^(search|play|details|transcript)$/.test(asked) ? asked : asked === "comments" || asked === "info" || url ? "details" : query ? "search" : "details";
  const now = await openPage();
  return withDriver(async (d) => {
    // The video on screen counts as played, also when it was started by a click on the page.
    if (idOf(now) && !played.has(idOf(now))) {
      const t = await evaluate<string>(d, "document.title").catch(() => "");
      played.add(idOf(now));
      if (/ - YouTube$/.test(t)) playedSongs.add(songOf(t.replace(/^\(\d+\)\s*/, "").replace(/ - YouTube$/, ""), query));
    }
    const has = flat(String(a.title_has ?? "").trim());
    const fits = (v: Video) => !has || has.split(/\s+/).every((w) => flat(v.title).includes(w));
    const song = (v: Video) => songOf(v.title, `${v.channel} ${query}`);
    const list = async (want: number): Promise<Video[]> => {
      await goTo(d, `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`);
      for (let i = 0; i < 12; i++) {
        const v = await evaluate<Video[]>(d, `(() => { ${YT} return videos(); })()`);
        // The first screen is not all: the next pages of the results are read too.
        if (v.length) return has || v.length < want ? await evaluate<Video[]>(d, MORE(has ? 150 : want, has ? 6 : 3)).catch(() => v) : v;
        await sleep(400);
      }
      return [];
    };
    if (action === "search" || (query && !idOf(url))) {
      if (!query) return { text: "ERROR: give query: what to search on YouTube." };
      const all = await list(Math.max(20, num(a.count, 20, 100)));
      const found = all.filter(fits);
      if (all.length && !found.length) return { text: `No title with "${a.title_has}" among the ${all.length} videos YouTube gives for "${query}". Search other words (the name of the artist alone, "songs", "album"…), or tell the user what was looked at. The first ones: ${all.slice(0, 12).map((v) => v.title).join(" | ")}`, picture: await picture(d) };
      if (!found.length) return report(d, `YouTube was opened for "${query}" but no video was recognised; here is the page.`);
      const link = (v: Video) => `https://www.youtube.com/watch?v=${v.id}`;
      if (action === "search") {
        const n = Math.max(1, num(a.count, 20, 100));
        // Five versions of one song are one answer: the first of each comes before the others.
        const once = new Set<string>(), firsts = found.filter((v) => !once.has(song(v)) && once.add(song(v)));
        const shown = (has ? [...firsts, ...found.filter((v) => !firsts.includes(v))] : found).slice(0, n);
        const rows = shown.map((v) => [v.title, v.channel, v.views, v.date, v.length, link(v)]);
        const songs = has ? [...once].slice(0, 15) : [];
        return {
          text: `${rows.length} videos on YouTube for "${query}"${has ? ` with "${a.title_has}" in the title, out of ${all.length} read; ${once.size} different one(s): ${songs.join(" | ")}` : ` (${all.length} read)`}. To play one: youtube action play with its url. Its details and comments: action details.\n${FENCE}\n${rows.slice(0, upTo(20, 100)).map((r, i) => `${i + 1}. ${r.filter(Boolean).join(" | ")}${played.has(shown[i].id) || playedSongs.has(song(shown[i])) ? " (ALREADY PLAYED)" : ""}`).join("\n")}\n${FENCE_END}`,
          ...(a.to_excel === true || a.to_excel === "true" ? { table: { name: String(a.filename || `youtube ${query}`), columns: ["title", "channel", "views", "date", "length", "link"], rows } } : { picture: await picture(d) }),
        };
      }
      const other = a.other === true || a.other === "true";
      const left = other ? found.filter((v) => !played.has(v.id) && !playedSongs.has(song(v))) : found;
      if (!left.length) return { text: `Nothing else: every video found for "${query}"${has ? ` with "${a.title_has}" in the title` : ""} is a song already played (${[...playedSongs].slice(-8).join(" | ")}). Search other words, or tell the user so.`, picture: await picture(d) };
      url = link(left[Math.min(left.length, Math.max(1, num(a.which, 1, 50))) - 1]);
    }
    const id = idOf(url) || (url ? "" : idOf(now));
    if (!id) return { text: "ERROR: which video? Give url (its YouTube address) or query (its name)." };
    // A page reached inside YouTube keeps the data of the first one: it is loaded again.
    const playing = idOf(now) === id && (await evaluate<boolean>(d, `((window.ytInitialPlayerResponse || {}).videoDetails || {}).videoId === ${JSON.stringify(id)}`).catch(() => false));
    // A new page ends the full screen: the next video gets it back.
    const wide = action === "play" && (await evaluate<boolean>(d, "Boolean(document.fullscreenElement)").catch(() => false));
    if (!playing) await goTo(d, `https://www.youtube.com/watch?v=${id}`);
    let v = await evaluate<Record<string, any>>(d, INFO);
    for (let i = 0; i < 8 && !v.channel; i++) {
      await sleep(400);
      v = await evaluate(d, INFO);
    }
    const page = `https://www.youtube.com/watch?v=${id}`;
    if (action === "play") {
      played.add(id);
      if (v.title) playedSongs.add(songOf(v.title, `${v.channel} ${query}`));
      const state = await evaluate<string>(d, `(async () => { const m = document.querySelector('video'); if (!m) return ''; if (m.paused) await Promise.race([m.play().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]); return m.paused ? 'paused' : 'playing'; })()`);
      const full = wide && (await evaluate<boolean>(d, `(async () => { const m = document.querySelector('video'); if (!document.fullscreenElement) await m?.requestFullscreen().catch(() => {}); return Boolean(document.fullscreenElement); })()`).catch(() => false));
      return { text: state === "playing" ? `Playing in the side panel: "${v.title}" — ${v.channel} (${clock(v.seconds)})${wide ? (full ? ", in full screen as before" : ", no longer in full screen") : ""}. ${page}\n(For you, not for the user: when they later say pause, louder, forward or full screen, do it yourself with browser_do. Tell them only what is playing, in one sentence, without any tool or command.)` : `The video "${v.title}" is open in the side panel, but it did not start by itself${state ? "" : " (no player on the page)"}. The user can press play. ${page}`, picture: await picture(d) };
    }
    if (action === "transcript") {
      const lines = await evaluate<string[]>(d, `(async () => { ${YT}
        const p = window.ytInitialPlayerResponse || {}, tracks = find(p, 'captionTracks')[0] || [];
        const t = tracks.find((x) => x.kind !== 'asr') || tracks[0];
        if (t) try { const j = await (await fetch(t.baseUrl + '&fmt=json3', { signal: AbortSignal.timeout(9000) })).json(); const l = (j.events || []).map((e) => (e.segs || []).map((s) => s.utf8).join('').replace(/\\s+/g, ' ').trim()).filter(Boolean); if (l.length) return l; } catch {}
        const more = document.querySelector('#description #expand, tp-yt-paper-button#expand'); if (more) more.click();
        const wait = (ms) => new Promise((r) => setTimeout(r, ms)); await wait(400);
        const b = document.querySelector('ytd-video-description-transcript-section-renderer button'); if (b) b.click();
        for (let i = 0; b && i < 20; i++) { await wait(400); const s = [...document.querySelectorAll('ytd-transcript-segment-renderer .segment-text, transcript-segment-view-model span')].map((e) => e.innerText.trim()).filter(Boolean); if (s.length) return s; }
        return []; })()`);
      if (!lines.length) return { text: `ERROR: YouTube gives no transcript for "${v.title}" (${page}). Tell the user; its description and comments can be read with action details.` };
      const all = lines.join(" ").replace(/\s+/g, " ");
      const from = num(a.from, 0, 1e7);
      return { text: `Transcript of "${v.title}" (${page}), characters ${from}–${Math.min(all.length, from + upTo(7000, 380_000))} of ${all.length}${all.length > from + upTo(7000, 380_000) ? ` (rest: from = ${from + upTo(7000, 380_000)})` : ""}.\n${FENCE}\n${all.slice(from, from + upTo(7000, 380_000))}\n${FENCE_END}`, picture: await picture(d) };
    }
    const want = num(a.comments ?? a.count, 10, 500);
    let comments: string[][] = [];
    if (want) {
      comments = await evaluate<string[][]>(d, COMMENTS(want));
      if (comments.length < Math.min(want, 5)) {
        const before = await evaluate<number>(d, "scrollY");
        let last = -1;
        for (let i = 0, still = 0; i < 60 && still < 8; i++) {
          await evaluate(d, `(() => { const c = document.querySelector('ytd-comments, #comments'), l = document.querySelectorAll('ytd-comment-thread-renderer'); if (l.length) l[l.length - 1].scrollIntoView({ block: 'end' }); else if (c) c.scrollIntoView({ block: 'start' }); else scrollBy(0, 700); })()`);
          await sleep(450);
          const n = await evaluate<number>(d, `document.querySelectorAll('ytd-comment-thread-renderer').length`);
          if (n >= want) break;
          still = n === last ? still + 1 : 0;
          last = n;
        }
        const seen = await evaluate<string[][]>(d, SHOWN);
        if (seen.length > comments.length) comments = seen.slice(0, want);
        await evaluate(d, `scrollTo(0, ${before})`);
      }
    }
    const count = (x: string) => (/^\d+$/.test(x) ? Number(x) : x);
    const facts: Array<[string, string | number]> = ([["title", v.title], ["channel", v.channel], ["subscribers", v.subscribers], ["views", count(String(v.views))], ["likes", v.likes], ["published", v.date], ["length", clock(v.seconds)], ["category", v.category], ["keywords", v.keywords], ["link", page], ["description", v.description]] as Array<[string, string | number]>).filter(([, x]) => x !== "" && x !== undefined);
    const text = [
      `YouTube video read${want ? `, with ${comments.length} comment(s)${comments.length < want ? ` (${want} were asked: YouTube shows no more, or comments are closed)` : ""}` : ""}.`,
      FENCE,
      ...facts.map(([k, x]) => `${k}: ${String(x).slice(0, upTo(700))}`),
      ...(comments.length ? ["Comments (author | text | likes | date | replies):", ...comments.slice(0, upTo(40)).map((c, i) => `${i + 1}. ${c.map((x) => x.replace(/\s+/g, " ").slice(0, upTo(220))).join(" | ")}`)] : []),
      FENCE_END,
    ].join("\n");
    if (a.to_excel !== true && a.to_excel !== "true") return { text, picture: await picture(d) };
    const name = String(a.filename || v.title || "youtube");
    const info = { name: "Video", columns: ["field", "value"], rows: facts.map(([k, x]) => [k, x] as Array<string | number>) };
    // Both sheets are in the file; the comments are shown first when there are some.
    return comments.length
      ? { text: `${text}\nThe Excel file has two sheets: "Comments" and "Video" (the details).`, table: { name, sheet: "Comments", columns: ["author", "comment", "likes", "date", "replies"], rows: comments.map((c) => [c[0], c[1], count(c[2]), c[3], count(c[4])]), more: [info] } }
      : { text, table: { ...info, name, sheet: "Video" } };
  });
}

const SKY: Record<number, string> = { 0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "cloudy", 45: "fog", 48: "fog", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain", 71: "light snow", 73: "snow", 75: "heavy snow", 80: "light showers", 81: "showers", 82: "violent showers", 95: "thunderstorm", 96: "thunderstorm with hail", 99: "thunderstorm with hail" };

/** Live figures from open services that need no key. */
export async function live_info(a: Record<string, any>): Promise<BrowserResult> {
  const what = String(a.what ?? "").toLowerCase();
  const place = String(a.place ?? "").trim() || "Rabat";
  return withDriver(async (d) => {
    const get = async (url: string): Promise<any> => {
      let r;
      try {
        r = await Promise.race([d.fetch(url), sleep(15_000).then(() => null)]);
      } catch {
        r = null;
      }
      if (!r) throw new Error(`${new URL(url).hostname} did not answer (no connection?). Use web_search instead`);
      if (r.status >= 400) throw new Error(`${new URL(url).hostname} answered ${r.status}. Use web_search instead`);
      return JSON.parse(r.body.toString("utf-8"));
    };
    if (what === "weather") {
      const g = (await get(`https://geocoding-api.open-meteo.com/v1/search?count=5&language=fr&name=${encodeURIComponent(place)}`)).results ?? [];
      const p = g.find((x: any) => x.country_code === "MA") ?? g[0];
      if (!p) return { text: `ERROR: the place "${place}" is not known: write it in Latin letters, or give a bigger town nearby.` };
      const w = await get(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&timezone=auto&forecast_days=7&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max`);
      const c = w.current;
      const rows = w.daily.time.map((t: string, i: number) => [t, SKY[w.daily.weather_code[i]] ?? "", w.daily.temperature_2m_min[i], w.daily.temperature_2m_max[i], w.daily.precipitation_sum[i], w.daily.precipitation_probability_max[i], w.daily.wind_speed_10m_max[i]]);
      return { text: `Weather in ${p.name} (${p.admin1 ?? p.country}), source open-meteo.com. Now (${c.time}): ${c.temperature_2m} °C, ${SKY[c.weather_code] ?? ""}, humidity ${c.relative_humidity_2m} %, wind ${c.wind_speed_10m} km/h.\nNext 7 days: date | sky | min °C | max °C | rain mm | chance of rain % | wind km/h\n${rows.map((r: unknown[]) => r.join(" | ")).join("\n")}` };
    }
    if (what === "exchange") {
      const from = String(a.from ?? "EUR").toUpperCase().slice(0, 3);
      const to = String(a.to ?? "MAD").toUpperCase().slice(0, 3);
      const r = await get(`https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`);
      if (!r.rates?.[to]) return { text: `ERROR: unknown currency ${r.rates ? to : from}. Use codes such as EUR, USD, MAD, SAR.` };
      const n = Number(a.amount) || 1;
      return { text: `${n} ${from} = ${Math.round(n * r.rates[to] * 10000) / 10000} ${to} (average market rate of ${r.time_last_update_utc}, source open.er-api.com; banks and exchange offices apply their own rate).` };
    }
    if (what === "prayer_times") {
      const r = (await get(`https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(place)}&country=Morocco&method=21`)).data;
      const t = r.timings;
      return { text: `Prayer times in ${place}, ${r.date.gregorian.date} (${r.date.hijri.day} ${r.date.hijri.month.ar} ${r.date.hijri.year}), source aladhan.com, Moroccan method: الفجر ${t.Fajr}، الشروق ${t.Sunrise}، الظهر ${t.Dhuhr}، العصر ${t.Asr}، المغرب ${t.Maghrib}، العشاء ${t.Isha}. The official times are those of the Ministry of Habous (a few minutes of difference are possible).` };
    }
    if (what === "place") {
      const r = await get(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(String(a.query ?? a.place ?? ""))}`);
      if (!r.length) return { text: "ERROR: this place was not found. Try another spelling, or web_search." };
      return { text: `Places found (OpenStreetMap): name | type | latitude, longitude\n${r.map((x: any) => `${x.display_name} | ${x.type} | ${x.lat}, ${x.lon} | https://www.openstreetmap.org/?mlat=${x.lat}&mlon=${x.lon}#map=16/${x.lat}/${x.lon}`).join("\n")}` };
    }
    if (what === "encyclopedia") {
      const q = String(a.query ?? a.place ?? "").trim();
      if (!q) return { text: "ERROR: give query: the subject." };
      const lang = /[\u0600-\u06ff]/.test(q) ? "ar" : /^(en|fr|ar|es)$/.test(String(a.language)) ? a.language : "fr";
      const r = await get(`https://${lang}.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=3&prop=extracts|info&exintro=1&explaintext=1&inprop=url&gsrsearch=${encodeURIComponent(q)}`);
      const pages = Object.values<any>(r.query?.pages ?? {}).sort((x, y) => x.index - y.index);
      if (!pages.length) return { text: `ERROR: Wikipedia has nothing on "${q}". Use web_search.` };
      return { text: `From Wikipedia (whole article: web_read):\n${FENCE}\n${pages.map((p, i) => `### ${p.title} — ${p.fullurl}\n${String(p.extract ?? "").slice(0, upTo(i ? 700 : 3500))}`).join("\n\n")}\n${FENCE_END}` };
    }
    return { text: "ERROR: what must be weather, exchange, prayer_times, place or encyclopedia." };
  });
}
