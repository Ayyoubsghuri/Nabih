/** Hears where a sentence of the user begins and ends, from the loudness alone (about 12 times a second). What is quiet and what is loud is learnt from the room and the microphone, all the time. */
export class Ear {
  private last: number[] = [];
  private loud: number[] = [];
  private top = 0;
  private quietSince = 0;
  private spoke = 0;
  private heardAt: number;
  constructor(private from: number, /** Silence that ends a sentence. */ private pause = 1300) { this.heardAt = from; }
  /** They have begun to speak. */
  get began() { return this.spoke > 0; }
  /** Nothing like a voice for so long (ms). */
  deaf(now: number) { return this.spoke ? 0 : now - this.heardAt; }
  /** "done": they have spoken and are silent now. "empty": nothing for a while, the recording starts again. */
  hear(peak: number, now: number): "" | "speaks" | "done" | "empty" {
    this.last.push(peak);
    if (this.last.length > 60) this.last.shift();
    // The room: the quietest moments of the last five seconds. Between two words it can be heard too.
    const room = this.last.length < 4 ? 0.01 : [...this.last].sort((a, b) => a - b)[Math.floor(this.last.length * 0.15)];
    // Once a voice is known, what is far below it is silence, also when the microphone makes the noise louder by itself.
    this.top = this.spoke ? Math.max(peak, this.top * 0.995) : 0;
    const on = peak > Math.max(0.006, room * 2.5) || (this.spoke > 0 && peak > this.top * 0.45);
    if (on) {
      this.quietSince = 0;
      this.loud = [...this.loud.filter((t) => now - t < 1000), now];
      if (this.loud.length >= 3 && !this.spoke) this.spoke = this.loud[0], this.top = Math.max(...this.last);
      this.heardAt = now;
    } else this.quietSince ||= now;
    if (this.spoke) return (this.quietSince && now - this.quietSince >= this.pause) || now - this.spoke > 90_000 ? "done" : "speaks";
    return now - this.from > 20_000 && now - (this.loud.at(-1) ?? 0) > 1000 ? "empty" : "";
  }
}
