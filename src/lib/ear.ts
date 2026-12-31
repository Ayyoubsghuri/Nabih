/** Hears where a sentence of the user begins and ends, from the loudness alone (about 12 times a second). */
export class Ear {
  private floor = 0.01;
  private loud = 0;
  private quietSince = 0;
  private spoke = 0;
  constructor(private from: number, /** Silence that ends a sentence. */ private pause = 1300) {}
  /** "done": they have spoken and are silent now. "empty": nothing for a while, the recording starts again. */
  hear(peak: number, now: number): "" | "speaks" | "done" | "empty" {
    const on = peak > Math.max(0.02, this.floor * 3);
    // The noise of the room is learnt while nobody speaks.
    if (!on && !this.spoke) this.floor = this.floor * 0.95 + peak * 0.05;
    if (on) {
      this.quietSince = 0;
      if (++this.loud >= 3) this.spoke ||= now;
    } else {
      this.quietSince ||= now;
      if (now - this.quietSince > 400 && !this.spoke) this.loud = 0;
    }
    if (this.spoke) return (this.quietSince && now - this.quietSince >= this.pause) || now - this.spoke > 120_000 ? "done" : "speaks";
    return now - this.from > 20_000 && !this.loud ? "empty" : "";
  }
}
