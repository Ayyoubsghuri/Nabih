/** What the desktop app says about the agent's web page. */
export interface BrowserState {
  open: boolean;
  url?: string;
  title?: string;
  loading?: boolean;
  canGoBack?: boolean;
  tabs?: Array<{ title: string; active: boolean }>;
}

/** What the desktop app does outside its window. */
export interface Desk { keep: boolean; notify: boolean; quick: boolean; /** What the small window looks like. */ style: "notch" | "island" | "glass" | "black"; key: string; keys: string[]; problem: string; select: boolean }

/** A conversation that goes from one window to the other. */
export interface Talk { id: string; title: string; ask: string; turns: Array<{ role: "user" | "assistant"; content: string }>; /** The buttons under its last answer. */ follow?: { id: string; yes: string; no: string } }
declare global {
  /** API exposed by the desktop app (electron/preload.cjs); undefined in a normal browser. */
  interface Window {
    nabihDesktop?: {
      platform: string;
      /** This Windows can blur what is behind a window. */
      glass?: boolean;
      setTheme: (dark: boolean, look?: string, glass?: boolean, mode?: string) => void;
      openWorkFolder: () => void;
      pathOf?: (file: File) => string;
      mic?: { status: () => Promise<string>; openSettings: () => void };
      desk?: {
        get: () => Promise<Desk>;
        set: (patch: Partial<Desk>) => Promise<Desk>;
        small?: (talk: Partial<Talk>) => void;
        onAsk: (cb: (talk: Talk) => void) => () => void;
        onFile?: (cb: (path: string) => void) => () => void;
      };
      browser?: {
        place: (rect: { x: number; y: number; width: number; height: number } | null) => void;
        nav: (what: string) => void;
        onState: (cb: (state: BrowserState) => void) => () => void;
      };
    };
  }
}
