/** Microphone: open it, choose it, follow its level, and say exactly why it does not work. */
export interface MicProblem {
  text: string;
  /** Offer the button that opens the microphone settings of Windows / macOS. */
  settings?: boolean;
}

const KEY = "nabih.mic";
export const savedMic = () => {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
};
export const saveMic = (id: string) => {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* private window */
  }
};

export async function listMics(): Promise<Array<{ id: string; label: string }>> {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
  return all
    .filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications")
    .map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
}

export async function openMic(): Promise<MediaStream> {
  const id = savedMic();
  // Quiet laptop microphones need the automatic gain.
  const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  if (id) {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: { ...audio, deviceId: { exact: id } } });
    } catch (e) {
      // The chosen microphone was unplugged: use the default one.
      if (!/^(OverconstrainedError|NotFoundError)$/.test((e as DOMException)?.name)) throw e;
      saveMic("");
    }
  }
  return navigator.mediaDevices.getUserMedia({ audio });
}

export async function explainMic(e: unknown): Promise<MicProblem> {
  const name = (e as DOMException)?.name ?? "";
  const desktop = window.nabihDesktop?.mic;
  const status = await desktop?.status().catch(() => "unknown");
  const mac = window.nabihDesktop?.platform === "darwin";
  if (status === "denied" || status === "restricted" || (name === "NotAllowedError" && desktop))
    return {
      text: mac
        ? "macOS blocks the microphone for Nabih. Allow it in the settings, then start Nabih again."
        : 'Windows blocks the microphone. Turn on "Microphone access" and "Let desktop apps access your microphone", then try again.',
      settings: true,
    };
  if (name === "NotAllowedError" && "quick" in window) return { text: "The microphone is blocked. Allow it for desktop apps in the privacy settings of the computer, then try again." };
  if (name === "NotAllowedError") return { text: "The browser blocks the microphone. Click the icon beside the address, allow the microphone, then try again." };
  if (name === "NotFoundError") return { text: "No microphone found. Plug one in, or turn it on in the sound settings of the computer.", settings: Boolean(desktop) };
  if (name === "NotReadableError" || name === "AbortError") return { text: "The microphone is used by another program (Teams, Zoom, WhatsApp…) or its driver does not answer. Close that program, then try again.", settings: Boolean(desktop) };
  return { text: `The microphone did not start: ${(e as Error)?.message || name || "unknown error"}`, settings: Boolean(desktop) };
}

/** Calls back about 12 times a second with the loudest sample (0 to 1). Returns the function that stops it. */
export function followLevel(stream: MediaStream, onLevel: (peak: number) => void): () => void {
  const ctx = new AudioContext();
  void ctx.resume();
  const node = ctx.createAnalyser();
  node.fftSize = 2048;
  const source = ctx.createMediaStreamSource(stream);
  source.connect(node);
  const buf = new Float32Array(node.fftSize);
  const timer = window.setInterval(() => {
    if (ctx.state !== "running") return;
    node.getFloatTimeDomainData(buf);
    onLevel(buf.reduce((m, x) => Math.max(m, Math.abs(x)), 0));
  }, 80);
  return () => {
    window.clearInterval(timer);
    source.disconnect();
    void ctx.close();
  };
}
