/**
 * ffmpeg for anything it can do with a video, a sound or a picture. The model writes the command as everybody writes it;
 * it is never given to a shell. It runs in an empty folder of its own: the files of the user are only read, what it makes is
 * then put in the results under a free name. Nothing is read from outside the work folder, nor from the network.
 */
import fs from "node:fs";
import path from "node:path";
import { dropDir, OUT, STATE, rel, safeName, workPath } from "./config.ts";
import { ffmpeg } from "./audio.ts";
import type { ToolOutput } from "./files.ts";
import { HOME, cleanEnv, runProgram } from "./toolkit.ts";

type Say = ((s: string) => void) | undefined;
const MADE = /\.(mp4|m4v|mov|mkv|webm|avi|gif|apng|webp|png|jpe?g|bmp|tiff?|mp3|wav|m4a|aac|ogg|opus|flac|srt|vtt|ass|ts|mpg|mpeg|3gp|wmv|ogv)$/i;
/** They read a list, a script or an address from elsewhere, or write beside the result. */
const NO_OPTION = /^-(?:\/|(?:filter_script|filter_complex_script|progress|report|vstats|vstats_file|attach|dump_attachment|sdp_file|protocol_whitelist|safe|passlogfile|print_graphs_file|stats_enc_\w+|stats_mux_\w+|fpre|vpre|apre|spre|enc_time_base_file)(?::|$))/i;
const ELSEWHERE = /:\/\/|(?<![\w.])(?:https?|ftps?|sftp|tcp|udp|udplite|rtmp\w*|rtsp|rtp|srt|srtp|tls|unix|pipe|fd|tee|subfile|concatf?|smb|gopher|ipfs|ipns|file)\s*:/i;
/** A file named inside a filter. */
const INSIDE = /\b(subtitles|ass|movie|amovie|textfile|fontfile|lut3d|lut1d|file|filename)=((?:f(?:ile(?:name)?)?=)?)('[^']*'|(?:\\.|[^:,;[\]'\\])+)/gi;

/** The words of a command line, as a terminal reads them; a backslash is kept, filters and Windows paths need it. */
export function words(line: string): string[] {
  const out: string[] = [];
  let now = "", open = "", any = false;
  for (const c of line.replace(/[\\^]\r?\n/g, " ")) {
    if (open) c === open ? (open = "") : (now += c);
    else if (c === '"' || (c === "'" && !now)) (open = c), (any = true);
    else if (/\s/.test(c)) (now || any) && out.push(now), (now = ""), (any = false);
    else now += c;
  }
  if (open) throw new Error(`a ${open} is not closed in the command`);
  if (now || any) out.push(now);
  return out;
}
const free = (name: string) => {
  const { name: n, ext } = path.parse(safeName(name));
  let out = path.join(OUT, `${n}${ext}`);
  for (let i = 2; fs.existsSync(out); i++) out = path.join(OUT, `${n}_${i}${ext}`);
  return out;
};
/** Into the results, also when they are on another disk. */
export function moveTo(from: string, to: string) {
  try {
    fs.renameSync(from, to);
  } catch (e: any) {
    if (e?.code !== "EXDEV") throw e;
    fs.copyFileSync(from, to);
    fs.rmSync(from, { force: true });
  }
}
const time = (h: string, m: string, s: string) => Number(h) * 3600 + Number(m) * 60 + Number(s);
const clock = (s: number) => `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor((s / 60) % 60)).padStart(s >= 3600 ? 2 : 1, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** The command made safe: what is read, what is written, and the arguments themselves. */
export function prepare(line: string, dir: string): { args: string[]; reads: string[] } {
  const all = words(line.trim().replace(/^```\w*\s*|\s*```$/g, ""));
  const asks = /^(.*[\\/])?ffprobe(\.exe)?$/i.test(all[0] ?? "");
  if (asks || /^(.*[\\/])?ffmpeg(\.exe)?$/i.test(all[0] ?? "")) all.shift();
  // ffprobe takes its file without -i.
  if (asks && !all.includes("-i") && all.length) all.splice(-1, 0, "-i");
  if (/^(\/dev\/null|nul)$/i.test(all[all.length - 1] ?? "")) all[all.length - 1] = "-";
  const args: string[] = [], reads: string[] = [];
  let copies = 0;
  for (let i = 0; i < all.length; i++) {
    let w = all[i];
    if (/^-(y|n|hide_banner|nostdin|stats|nostats)$/i.test(w)) continue;
    if (/^(&&?|\|\|?|;|>{1,2}|<|2>&1)$/.test(w)) throw new Error("one ffmpeg command at a time, without && | ; >");
    if (NO_OPTION.test(w)) throw new Error(`the option ${w} is not available here. To join files: several -i and the concat filter`);
    if (w === "-i") {
      const name = all[++i] ?? "";
      if (all[i - 3] === "-f" && /^lavfi$/i.test(all[i - 2])) {
        args.push("-i", checked(inner(name)));
        continue;
      }
      const p = workPath(name);
      if (!fs.existsSync(p) || !fs.statSync(p).isFile()) {
        if (/%\d*d|\*/.test(name)) throw new Error("a numbered series of pictures cannot be read: give each picture with its own -loop 1 -t SECONDS -i, then the concat filter");
        throw new Error(`not found: ${name}. Use the exact path of a file of the user`);
      }
      reads.push(p);
      // Only the file itself is opened, whatever a playlist says inside.
      args.push("-protocol_whitelist", "file", "-i", p);
      continue;
    }
    // What it makes: only its name counts.
    if (!w.startsWith("-") && !w.includes("=") && MADE.test(w) && !all[i - 1]?.match(/^-(metadata|c|codec|vf|af|filter)/i)) w = safeName(w.split(/[\\/]/).pop()!);
    args.push(checked(inner(w)));
  }
  return { args, reads };

  /** A subtitle or a font named in a filter is copied beside the work, under a name that no filter can misread. */
  function inner(w: string) {
    return w.replace(INSIDE, (whole, filter: string, key: string, value: string) => {
      const name = value.replace(/^'|'$/g, "").replace(/\\+([:'\\,;[\]])/g, "$1");
      const p = workPath(name);
      if (!fs.existsSync(p)) throw new Error(`not found: ${name} (in ${filter})`);
      if (fs.statSync(p).size > 2e9) throw new Error(`${name} is too big to be used in a filter: give it with -i`);
      const copy = `in${++copies}${path.extname(p).toLowerCase()}`;
      fs.copyFileSync(p, path.join(dir, copy));
      return `${filter}=${key}${copy}`;
    });
  }
}
function checked(w: string) {
  const plain = w.replace(/['"\\]/g, "");
  if (ELSEWHERE.test(plain)) throw new Error(`"${w.slice(0, 80)}": only files of the work folder can be used, not an address or a protocol`);
  if (/(^|[=:,;|\]])\s*\/[^/\s]/.test(plain) || /(^|[^a-z0-9])[a-z]:(?=[\\/])/i.test(w.replace(/\\:/g, ":")) || /\.\.(?=[\\/]|$)/.test(w)) throw new Error(`"${w.slice(0, 80)}": use the paths of the work folder (uploads/…), not another place`);
  return w;
}

/** What went wrong, without the pages ffmpeg writes before it. */
const reason = (err: string) =>
  err.split("\n").filter((l) => /error|invalid|not found|no such|unable|cannot|could not|unknown|unrecognized|failed|does not|matches no|not contain|undefined|must|missing|option|height not|width not/i.test(l) && !/^\s*(configuration|lib\w+)/i.test(l)).slice(-8).join("\n") || err.split("\n").slice(-6).join("\n");

async function facts(exe: string, file: string) {
  const r = await runProgram(exe, ["-hide_banner", "-nostdin", "-protocol_whitelist", "file", "-i", file], { cwd: HOME, env: cleanEnv(), seconds: 60 });
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(r.err);
  const streams = [...r.err.matchAll(/Stream #\d+:\d+.*?: ((?:Video|Audio|Subtitle): .*)/g)].map((m) => m[1].replace(/\s*\((default|forced)\)/g, "").slice(0, 160));
  return { seconds: d ? time(d[1], d[2], d[3]) : 0, streams };
}
const about = (f: { seconds: number; streams: string[] }, p: string) =>
  `${rel(p)}: ${f.seconds ? `${clock(f.seconds)}, ` : ""}${(fs.statSync(p).size / 1e6).toFixed(2)} MB${f.streams.length ? `\n  ${f.streams.join("\n  ")}` : ""}`;

export async function ffmpegTool(a: Record<string, any>, say: Say, signal?: AbortSignal): Promise<ToolOutput> {
  const line = String(a.command ?? "").trim();
  if (!line) return { text: 'ERROR: give command, e.g. ffmpeg -ss 5 -i uploads/film.mp4 -t 10 clip.mp4' };
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(STATE, { recursive: true });
  const dir = fs.mkdtempSync(path.join(STATE, "ffmpeg_"));
  try {
    const { args, reads } = prepare(line, dir);
    const exe = await ffmpeg(say);
    const known = await Promise.all(reads.map((p) => facts(exe, p)));
    // Without a result to write, it is a question about the files.
    const last = args[args.length - 1] ?? "", writes = last === "-" || (!last.startsWith("-") && args[args.length - 2] !== "-i" && MADE.test(last));
    if (/^\s*(\S*[\\/])?ffprobe/i.test(line) || !writes) {
      if (!reads.length) return { text: "ERROR: the command names no file to read (-i uploads/…)" };
      if (!/^\s*(\S*[\\/])?ffprobe/i.test(line) && args.length > reads.length * 4) return { text: `ERROR: the command must end with the name of the new file, with a usual ending (.mp4, .mp3, .gif, .png …)` };
      return { text: reads.map((p, i) => about(known[i], p)).join("\n") };
    }
    if (last === "-" && !/^null$/i.test(args[args.length - 2] ?? "")) return { text: "ERROR: give the new file a name instead of -" };
    const before = new Set(fs.readdirSync(dir));
    const total = Math.max(0, ...known.map((k) => k.seconds));
    let told = -1;
    const r = await runProgram(exe, ["-hide_banner", "-nostdin", "-y", ...args], {
      cwd: dir, env: cleanEnv(), seconds: Math.min(Math.max(Number(a.timeout_s) || 3600, 30), 6 * 3600), signal,
      onText: (t) => {
        const m = [...t.matchAll(/time=(\d+):(\d+):([\d.]+)/g)].pop();
        const at = m ? Math.floor(time(m[1], m[2], m[3])) : -1;
        if (at > told) say?.(`${clock((told = at))}${total ? ` of ${clock(total)}` : ""}`);
      },
    });
    if (r.code !== 0) return { text: `ERROR: ffmpeg could not do it${r.code === null ? ` (${r.why})` : ""}. Nothing was made; the files of the user are as they were.\n${reason(r.err).slice(-1500)}` };
    if (last === "-") return { text: r.err.split("\n").filter((l) => /^\[|^\s*"|dB|^[{}]/.test(l) && !/^\[(in|out)#/.test(l)).slice(-60).join("\n").slice(-6000) || "done" };
    const made = fs.readdirSync(dir).filter((n) => !before.has(n) && MADE.test(n) && fs.statSync(path.join(dir, n)).size > 0).sort();
    if (!made.length) return { text: `ERROR: nothing was made: the part asked for may be outside the file.\n${reason(r.err).slice(-800)}` };
    const links = made.map((n) => {
      const out = free(n);
      moveTo(path.join(dir, n), out);
      return out;
    });
    const shown = await Promise.all(links.slice(0, 6).map(async (p) => about(await facts(exe, p), p)));
    return { text: `Made, the first files are unchanged:\n${shown.join("\n")}${links.length > 6 ? `\n… and ${links.length - 6} more in ${rel(OUT) || "the folder"}` : ""}`, links: links.slice(0, 30) };
  } finally {
    dropDir(dir);
  }
}

export const FFMPEG_DECLARATION = {
  type: "function",
  function: {
    name: "ffmpeg",
    description: "Run ffmpeg on videos, sounds and pictures of the user: cut, join, compress, change size or format, turn, speed, burn subtitles, put a logo or a text, take pictures out of a video, make a GIF, replace the sound… Write ONE normal ffmpeg command. With only -i FILE it tells the length, size and codecs. The first files are never changed; the new one goes in the results.",
    parameters: { type: "object", properties: { command: { type: "string", description: 'e.g. ffmpeg -ss 00:01:05 -to 00:01:30 -i "uploads/my film.mp4" -c:v libx264 -crf 23 -c:a aac clip.mp4' }, timeout_s: { type: "number", description: "time limit (default 3600)" } }, required: ["command"] },
  },
} as const;
