/** Makes files themselves smaller: the pictures inside a PDF or an Office file, photos, videos and sounds. The originals are kept. */
import fs from "fs";
import JSZip from "jszip";
import path from "path";
import { CLI, OUT, WORK, rel, workPath } from "./config.ts";
import type { ToolOutput } from "./files.ts";
import { chosen, human, told } from "./folder.ts";

/** The longest side of a picture in pixels, and the quality of its JPEG. */
const STEPS: Array<[number, number]> = [[2400, 82], [2000, 68], [1700, 60], [1400, 52], [1100, 45]];
const START: Record<string, number> = { light: 0, normal: 1, strong: 3 };
const PICTURE = /\.(jpe?g|png|webp|bmp)$/i, OFFICE = /\.(docx|pptx|xlsx|docm|pptm|xlsm)$/i, FILM = /\.(mp4|mov|mkv|avi|webm|m4v|wmv|mpg|mpeg|3gp)$/i, SOUND = /\.(mp3|wav|m4a|flac|aac|ogg|opus|wma)$/i;

const canvas = async () => (await import("@napi-rs/canvas")) as any;
async function redraw(img: any, [side, quality]: [number, number], as: "jpeg" | "png" | "webp"): Promise<{ data: Buffer; w: number; h: number }> {
  const { createCanvas } = await canvas(), k = Math.min(1, side / Math.max(img.width, img.height));
  const w = Math.max(1, Math.round(img.width * k)), h = Math.max(1, Math.round(img.height * k)), c = createCanvas(w, h), x = c.getContext("2d");
  if (as === "jpeg") (x.fillStyle = "#fff"), x.fillRect(0, 0, w, h);
  x.imageSmoothingQuality = "high";
  x.drawImage(img, 0, 0, w, h);
  return { data: as === "png" ? await c.encode("png") : await c.encode(as, quality), w, h };
}
/** How many colours a JPEG has: 1 grey, 3, or 4 for printing. */
function inks(b: Uint8Array): number {
  for (let i = 2; i + 9 < b.length && b[i] === 0xff; ) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return b[i + 9];
    i += 2 + (b[i + 2] << 8) + b[i + 3];
  }
  return 0;
}

const SIGNED = "this PDF is signed and any change would break the signature";
export async function shrinkPdf(data: Buffer, step: [number, number], onStatus?: (s: string) => void): Promise<{ data: Buffer; pictures: number; done: number }> {
  const { PDFDocument, PDFName, PDFRawStream, PDFNumber, PDFArray, PDFDict, decodePDFRawStream } = await import("pdf-lib"), { loadImage, createCanvas } = await canvas();
  const doc = await PDFDocument.load(data, { updateMetadata: false }), n = (k: string) => PDFName.of(k);
  // A signature is not always readable from outside: some are packed with other objects.
  const signs = (v: unknown): boolean => v instanceof PDFDict && (v.has(n("ByteRange")) || signs(v.get(n("V"))));
  if (doc.context.enumerateIndirectObjects().some(([, v]) => signs(v))) throw new Error(SIGNED);
  let pictures = 0, done = 0;
  const all = doc.context.enumerateIndirectObjects().filter(([, v]) => v instanceof PDFRawStream && v.dict.lookup(n("Subtype")) === n("Image"));
  for (const [ref, v] of all) {
    const s = v as import("pdf-lib").PDFRawStream, d = s.dict;
    pictures++;
    // A mask, colours that are turned round or left out: the picture stays as it is.
    if (String(d.lookup(n("ImageMask")) ?? "") === "true" || d.has(n("Decode")) || d.lookup(n("Mask")) instanceof PDFArray) continue;
    let f: unknown = d.lookup(n("Filter"));
    if (f instanceof PDFArray) f = f.size() === 1 ? f.lookup(0) : null;
    const space = d.lookup(n("ColorSpace")), icc = space instanceof PDFArray && String(space.lookup(0)) === "/ICCBased" ? (space.lookup(1) as any)?.dict?.lookup(n("N")) : null;
    const parts = space === n("DeviceRGB") ? 3 : space === n("DeviceGray") ? 1 : icc instanceof PDFNumber ? icc.asNumber() : 0;
    try {
      let img: any = null;
      if (f === n("DCTDecode")) {
        if (![1, 3].includes(inks(s.contents)) || ![1, 3].includes(parts)) continue;
        img = await loadImage(Buffer.from(s.contents));
      } else if (f === n("FlateDecode") && [1, 3].includes(parts) && String(d.lookup(n("BitsPerComponent"))) === "8" && s.contents.length > 30_000) {
        const p = d.lookup(n("DecodeParms"));
        if (p instanceof PDFDict && Number(String(p.lookup(n("Predictor")) ?? 1)) > 1) continue;
        const w = Number(String(d.lookup(n("Width")))), h = Number(String(d.lookup(n("Height")))), raw = decodePDFRawStream(s).decode();
        if (raw.length < w * h * parts || w * h > 60e6) continue;
        img = createCanvas(w, h);
        const x = img.getContext("2d"), px = x.createImageData(w, h);
        for (let i = 0, j = 0; i < w * h; i++, j += parts) (px.data[i * 4] = raw[j]), (px.data[i * 4 + 1] = raw[j + (parts > 1 ? 1 : 0)]), (px.data[i * 4 + 2] = raw[j + (parts > 1 ? 2 : 0)]), (px.data[i * 4 + 3] = 255);
        x.putImageData(px, 0, 0);
      } else continue;
      const r = await redraw(img, step, "jpeg");
      if (r.data.length > s.contents.length * 0.9) continue;
      const dict = d.clone(doc.context);
      for (const k of ["Filter", "DecodeParms", "Length"]) dict.delete(n(k));
      dict.set(n("Filter"), n("DCTDecode"));
      dict.set(n("Width"), PDFNumber.of(r.w));
      dict.set(n("Height"), PDFNumber.of(r.h));
      dict.set(n("BitsPerComponent"), PDFNumber.of(8));
      if (parts === 1) dict.set(n("ColorSpace"), n("DeviceRGB"));
      doc.context.assign(ref, PDFRawStream.of(dict, r.data));
      done++;
      onStatus?.(`Picture ${pictures}/${all.length} of the PDF…`);
    } catch { /* a picture that cannot be read stays as it is */ }
  }
  return { data: Buffer.from(await doc.save({ useObjectStreams: true })), pictures, done };
}

export async function shrinkOffice(data: Buffer, step: [number, number]): Promise<Buffer> {
  const { loadImage } = await canvas(), z = await JSZip.loadAsync(data);
  for (const f of Object.values(z.files).filter((f) => !f.dir && /\/media\/[^/]+\.(jpe?g|png)$/i.test(f.name))) {
    try {
      const b = await f.async("nodebuffer");
      if (b.length < 30_000 || (/jpe?g$/i.test(f.name) && inks(b) === 4)) continue;
      const r = await redraw(await loadImage(b), step, /png$/i.test(f.name) ? "png" : "jpeg");
      if (r.data.length < b.length * 0.9) z.file(f.name, r.data);
    } catch { /* it stays as it is */ }
  }
  return z.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 9 } });
}

export async function compress_files(a: Record<string, any>, o: { onStatus?: (s: string) => void; signal?: AbortSignal } = {}): Promise<ToolOutput> {
  const files = chosen(a);
  if (!files.length) return { text: "ERROR: give paths: the files to make smaller." };
  const level = String(a.level ?? "normal").toLowerCase(), goal = Math.max(0, Number(a.target_mb) || 0) * 1e6;
  const steps = goal ? STEPS : [STEPS[START[level] ?? 1]], said: string[] = [], links: string[] = [];
  const dir = a.output ? workPath(CLI || /[\\/]/.test(String(a.output)) ? String(a.output) : `resultats/${a.output}`) : CLI ? WORK : OUT;
  const out = (p: string, ext = path.extname(p)) => {
    const n = path.parse(p).name;
    let q = path.join(dir, `${n}_compressed${ext}`);
    for (let i = 2; fs.existsSync(q); i++) q = path.join(dir, `${n}_compressed_${i}${ext}`);
    fs.mkdirSync(dir, { recursive: true });
    return q;
  };
  for (const [i, p] of files.entries()) {
    if (o.signal?.aborted) break;
    const before = fs.statSync(p).size;
    o.onStatus?.(`Making ${path.basename(p)} smaller (${i + 1}/${files.length})…`);
    try {
      if (FILM.test(p) || SOUND.test(p)) {
        const { ffmpegTool } = await import("./ffmpegTool.ts"), film = FILM.test(p), [crf, kb] = level === "strong" ? [32, 64] : level === "light" ? [23, 128] : [28, 96];
        const r = await ffmpegTool({ command: `ffmpeg -i "${rel(p)}" ${film ? `-c:v libx264 -preset medium -crf ${crf} -pix_fmt yuv420p -vf scale=trunc(iw/2)*2:trunc(ih/2)*2 -c:a aac` : "-vn -c:a libmp3lame"} -b:a ${kb}k "${path.parse(p).name}_compressed.${film ? "mp4" : "mp3"}"` }, o.onStatus, o.signal);
        const q = r.links?.[0];
        if (!q) said.push(`${rel(p)}: ${r.text.slice(0, 300)}`);
        else if (fs.statSync(q).size >= before) (fs.rmSync(q, { force: true }), said.push(`${rel(p)}: already small (${human(before)}), no file was made`));
        else (links.push(q), said.push(`${rel(p)}: ${human(before)} → ${human(fs.statSync(q).size)} → ${rel(q)}${goal && fs.statSync(q).size > goal ? " (still over the size asked: try level strong)" : ""}`));
        continue;
      }
      const data = fs.readFileSync(p), pdf = /\.pdf$/i.test(p), png = /\.png$/i.test(p);
      if (!pdf && !OFFICE.test(p) && !PICTURE.test(p)) { said.push(`${rel(p)}: this kind of file cannot be made smaller itself. zip_files puts it in an archive`); continue; }
      if (pdf && /\/ByteRange\s*\[/.test(data.toString("latin1"))) { said.push(`${rel(p)}: NOT done, ${SIGNED}`); continue; }
      let best: Buffer | null = null, note = "", ext = path.extname(p);
      for (const step of steps) {
        let now: Buffer;
        if (pdf) {
          const r = await shrinkPdf(data, step, o.onStatus);
          now = r.data;
          note = r.pictures && !r.done && !best ? ", its pictures were already small" : !r.pictures ? ", it holds only text" : "";
        } else if (OFFICE.test(p)) now = await shrinkOffice(data, step);
        else {
          const { loadImage } = await canvas(), img = await loadImage(data);
          now = (await redraw(img, step, png ? "png" : /webp$/i.test(ext) ? "webp" : "jpeg")).data;
          if (/\.bmp$/i.test(ext)) ext = ".jpg";
        }
        if (!best || now.length < best.length) best = now;
        if (goal && best.length <= goal) break;
      }
      if (!best || best.length > before * 0.97) { said.push(`${rel(p)}: already small (${human(before)})${note}, no file was made${png ? ". images with action convert, format jpg makes a photo in PNG much smaller" : ""}`); continue; }
      const q = out(p, ext);
      fs.writeFileSync(q, best);
      links.push(q);
      said.push(`${rel(p)}: ${human(before)} → ${human(best.length)} (${Math.round((1 - best.length / before) * 100)}% smaller) → ${rel(q)}${goal && best.length > goal ? `. ${human(goal)} was not reached: this is the smallest that can still be read${pdf ? ". pdf_tools can split it" : ""}` : ""}`);
    } catch (e: any) {
      said.push(`${rel(p)}: NOT done (${/encrypted/i.test(e?.message) ? "this PDF is protected by a password" : e?.message ?? e})`);
    }
  }
  return { text: `${links.length ? "" : "ERROR: no smaller file was made.\n"}${told(said, 40)}\nThe originals are kept.`, links: links.slice(0, 20) };
}
