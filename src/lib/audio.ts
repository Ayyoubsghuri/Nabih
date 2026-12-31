/**
 * Decode an audio or video file in the page and resample it to 16 kHz mono 16-bit PCM (base64),
 * the input of the local speech-to-text on the server. The browser's own decoders handle
 * MP3, WAV, M4A/AAC, OGG/Opus, WEBM and the audio track of most MP4 videos: no ffmpeg needed.
 */
const RATE = 16000;
/** A longer sound is not sent twice: the server reads the file itself. */
const MAX_SECONDS = 10 * 60;

export async function fileToPcm16k(file: Blob): Promise<string | null> {
  const AC: typeof AudioContext | undefined = window.AudioContext ?? (window as any).webkitAudioContext;
  if (!AC || typeof OfflineAudioContext === "undefined") return null;
  const ctx = new AC();
  try {
    const decoded = await ctx.decodeAudioData(await file.arrayBuffer());
    if (decoded.duration > MAX_SECONDS) return null;
    const seconds = decoded.duration;
    const length = Math.max(1, Math.ceil(seconds * RATE));
    // OfflineAudioContext mixes the channels down to mono and resamples to 16 kHz.
    const offline = new OfflineAudioContext(1, length, RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const mono = (await offline.startRendering()).getChannelData(0);
    const bytes = new Uint8Array(mono.length * 2);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < mono.length; i++) {
      const v = Math.max(-1, Math.min(1, mono[i]));
      view.setInt16(i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
    }
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  } catch {
    return null;
  } finally {
    void ctx.close();
  }
}
