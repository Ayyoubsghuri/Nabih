/**
 * The designs of presentations that the user can choose beside the chat: before the slides are made, or after
 * (the same slides are then drawn again, without the model). The pictures are made by scripts/deck-previews.mts.
 */
import fs from "fs";
import path from "path";
import type { Express } from "express";
import { DATA_DIR } from "./config.ts";
import { stylesOf } from "./slides.ts";

export interface DeckTemplate { id: string; name: string; for: string; dark: boolean }
export function deckTemplates(): DeckTemplate[] {
  return [
    { id: "green", name: "Nabih green", for: "any subject, reports, projects", dark: false },
    ...Object.values(stylesOf()).map((s) => ({ id: s.id, name: s.name, for: s.for, dark: s.dark })).sort((a, b) => Number(a.dark) - Number(b.dark)),
    { id: "blue", name: "Steel blue", for: "figures, short and plain", dark: false },
    { id: "dark", name: "Night", for: "a dark room, large figures", dark: true },
  ];
}
export const AUTO = "auto";
const known = (id: unknown): id is string => id === AUTO || deckTemplates().some((t) => t.id === id);

/** How long the slides wait for a choice: nobody may be there. */
const WAIT = Number(process.env.NABIH_TEMPLATE_WAIT ?? 120_000);
/** What each conversation chose: the same presentation made again keeps its design. */
const chosen = new Map<string, string>();
interface Pick { conv: string; choice?: string; wake?: () => void }
const picks = new Map<string, Pick>();

/** The panel is open: the user can choose while the facts are gathered. */
export function openPick(conv: string) {
  const id = Math.random().toString(36).slice(2), p: Pick = { conv };
  picks.set(id, p);
  return {
    id,
    before: chosen.get(conv),
    /** The choice, or nothing: Nabih then takes the design itself. */
    async wait(signal: AbortSignal, say: (seconds: number) => void): Promise<string | undefined> {
      if (!p.choice && !chosen.has(conv) && !signal.aborted) {
        say(Math.round(WAIT / 1000));
        await new Promise<void>((done) => {
          const t = setTimeout(end, WAIT);
          function end() { clearTimeout(t); signal.removeEventListener("abort", end); done(); }
          p.wake = end;
          signal.addEventListener("abort", end, { once: true });
        });
      }
      picks.delete(id);
      const c = p.choice ?? chosen.get(conv);
      return c === AUTO ? undefined : c;
    },
    close: () => void picks.delete(id),
  };
}

export function templateRoutes(app: Express, o: { studio: (file: string) => Promise<unknown>; inTurn: <T>(work: () => Promise<T>) => Promise<T> }): void {
  app.get("/api/deck-templates", async (req, res) => {
    let deck: { ours: boolean; theme?: string } | null = null;
    if (req.query.path) {
      const { designOf } = await import("./slideEdit.ts");
      deck = await designOf(String(req.query.path)).catch(() => null);
    }
    res.json({ templates: deckTemplates(), deck });
  });
  app.get("/api/deck-templates/:id.webp", (req, res) => {
    const f = path.join(DATA_DIR, "design", "previews", `${path.basename(String(req.params.id))}.webp`);
    if (!fs.existsSync(f)) return void res.status(404).end();
    res.type("webp").set("Cache-Control", "max-age=3600").send(fs.readFileSync(f));
  });
  app.post("/api/deck-template", async (req, res) => {
    try {
      const { pick, template, path: file, conv } = req.body ?? {};
      if (!known(template)) throw new Error("this design does not exist");
      const p = picks.get(String(pick ?? ""));
      if (p) {
        p.choice = template;
        chosen.set(p.conv, template);
        p.wake?.();
        return void res.json({ waiting: true });
      }
      if (!file) throw new Error("there is no presentation to change yet");
      if (template === AUTO) throw new Error("choose a design");
      const { restyle } = await import("./slideEdit.ts");
      const r = await o.inTurn(() => restyle(String(file), template));
      if (conv) chosen.set(String(conv), template);
      res.json({ studio: await o.studio(r.path), slides: r.slides, again: r.again });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
    }
  });
}
