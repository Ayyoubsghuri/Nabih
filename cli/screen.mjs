/**
 * The screen of the terminal with the name of Nabih fixed at the top. The text goes under it, and what leaves the screen
 * goes to the normal history of the window: the mouse wheel, selecting and copying work as usual.
 */
import { hasArabic, sideOf, turned } from "./arabic.mjs";

const HEAD = 3;
const SGR = /^\x1b\[[0-9;]*m/;

export class Screen {
  /** @param {NodeJS.WriteStream} out @param {(s: string) => number} width @param {(columns: number) => string[]} head */
  constructor(out, width, head) {
    Object.assign(this, { out, width, head, on: false, lines: [""], rows: [""], w: 0, top: 0, style: "", sides: [null], turn: false });
  }
  get height() {
    return this.out.rows || 30;
  }
  get columns() {
    return Math.max(20, (this.out.columns || 100) - 1);
  }
  get row() {
    return HEAD + this.rows.length - this.top;
  }
  start() {
    if (this.height < 12 || this.columns < 40) return;
    this.on = true;
    // What was in the window before stays above, in its history.
    this.out.write(`\x1b[${this.height};1H${"\n".repeat(this.height)}\x1b[2J${this.header()}${this.at(this.row)}`);
    this.resized = () => {
      this.wrapAll();
      this.paint();
      this.onResize?.();
    };
    this.out.on("resize", this.resized);
  }
  /** A row as it is sent to the window: Arabic in the order in which it is read, when the window does not do it. */
  show(i, row = this.rows[i]) {
    return this.turn ? turned(row, this.sides[i]) : row;
  }
  at(row, col = 1) {
    return `\x1b[${row};${col}H`;
  }
  header() {
    const l = this.head(this.columns);
    return Array.from({ length: HEAD }, (_, i) => `${this.at(i + 1)}\x1b[0m\x1b[2K${this.show(-1, l[i] ?? "")}\x1b[0m`).join("");
  }
  /** The first line of the text leaves by the top of the window, the name comes back on it. */
  scroll() {
    const gone = this.show(this.top++);
    return `${this.at(1)}\x1b[0m\x1b[2K${gone}\x1b[0m${this.at(this.height)}\n${this.header()}${this.at(this.height)}\x1b[2K`;
  }
  /** `more`: the same line goes on, its direction too. */
  newRow(more = false) {
    this.rows.push(this.style);
    this.sides.push(more ? sideOf(this.lines[this.lines.length - 1]) : null);
    this.w = 0;
    if (!this.on) return "\n";
    return this.row > this.height ? `${this.scroll()}${this.style}` : `\r\n\x1b[2K`;
  }
  write(text) {
    if (!this.on && !this.turn) return void this.out.write(text);
    let s = "";
    let i = 0;
    // A row with Arabic is not written letter by letter: every letter moves the others. It is drawn when its text is there.
    const arabic = () => this.turn && hasArabic(this.rows[this.rows.length - 1]);
    let late = false;
    const draw = () => {
      if (late) s += `\r\x1b[0m\x1b[2K${this.show(this.rows.length - 1)}`;
      late = false;
    };
    while (i < text.length) {
      const c = text[i];
      if (c === "\x1b") {
        const m = SGR.exec(text.slice(i, i + 40));
        if (m) {
          this.style = /^\x1b\[0?m$/.test(m[0]) ? "" : this.style + m[0];
          this.rows[this.rows.length - 1] += m[0];
          this.lines[this.lines.length - 1] += m[0];
          if (!late) s += m[0];
          i += m[0].length;
        } else if (text.startsWith("\x1b[2K", i)) {
          this.rows[this.rows.length - 1] = this.lines[this.lines.length - 1] = this.style;
          this.w = 0;
          this.sides[this.sides.length - 1] = null;
          late = false;
          s += `\r\x1b[0m\x1b[2K${this.style}`;
          i += 4;
        } else i++;
        continue;
      }
      i++;
      if (c === "\r") {
        s += c;
        continue;
      }
      if (c === "\n") {
        draw();
        this.lines.push(this.style);
        s += this.newRow();
        continue;
      }
      const ch = c === "\t" ? "  " : String.fromCodePoint(text.codePointAt(i - 1));
      if (c !== "\t") i += ch.length - 1;
      const w = this.width(ch);
      if (this.w + w > this.columns) {
        // A word is not cut in two: it goes to the next line with what is written of it.
        const row = this.rows[this.rows.length - 1];
        // The mark of a colour just before the word is not a part of it.
        const word = /(?:^|\s|\x1b\[[0-9;]*m)([^\s\x1b]{1,24})$/.exec(row)?.[1] ?? "";
        const n = this.width(word);
        if (ch !== " " && word && n < this.columns - 10 && n < this.w) {
          this.rows[this.rows.length - 1] = row.slice(0, row.length - word.length);
          s += `\r\x1b[0m\x1b[2K${this.show(this.rows.length - 1)}`;
          late = false;
          s += this.newRow(true);
          this.rows[this.rows.length - 1] += word;
          if (arabic()) late = true;
          else s += word;
          this.w = n;
        } else {
          draw();
          s += this.newRow(true);
        }
      }
      this.rows[this.rows.length - 1] += ch;
      this.lines[this.lines.length - 1] += ch;
      this.w += w;
      if (late || arabic()) late = true;
      else s += ch;
    }
    draw();
    this.trim();
    // Together: the terminal shows the result only.
    this.out.write(s.includes("\x1b[1;1H") ? `\x1b[?2026h\x1b[?25l${s}\x1b[?25h\x1b[?2026l` : s);
  }
  trim() {
    if (this.top > 4000) {
      this.rows.splice(0, this.top - 500);
      this.sides.splice(0, this.top - 500);
      this.top = 500;
    }
    if (this.lines.length > 3000) this.lines.splice(0, this.lines.length - 2000);
  }
  /** Other width: the last lines are cut again. */
  wrapAll() {
    const { lines, out } = this;
    const text = lines.slice(-this.height * 2).join("\n");
    const quiet = { rows: 1e9, columns: out.columns, write() {} };
    const s = new Screen(quiet, this.width, this.head);
    s.on = true;
    s.write(text);
    this.rows = s.rows;
    this.sides = s.sides;
    this.w = s.w;
    this.top = Math.max(0, this.rows.length - (this.height - HEAD));
  }
  /**
   * Everything that must be visible, drawn again. Row by row and never with "erase the screen" (2J): the consoles of Windows
   * answer it by pushing the whole screen into their history, where every line would then be found several times.
   */
  paint() {
    if (!this.on) return;
    const shown = this.rows.slice(this.top).map((r, i) => this.show(this.top + i, r));
    let s = `\x1b[?2026h\x1b[r\x1b[0m${this.header()}`;
    for (let i = 0; i < this.height - HEAD; i++) s += `${this.at(HEAD + 1 + i)}\x1b[0m\x1b[2K${shown[i] ?? ""}`;
    this.out.write(`${s}${this.at(this.row, this.w + 1)}\x1b[?2026l`);
  }
  top3() {
    if (this.on) this.out.write(`\x1b7${this.header()}\x1b8`);
  }
  /** Free lines under the cursor, for what is drawn there for a moment (the line being typed, a list). */
  room(n) {
    if (!this.on) return;
    let s = "";
    for (let more = this.row + Math.min(n, this.height - HEAD - 1) - this.height; more > 0; more--) s += this.scroll();
    if (s) this.out.write(`\x1b[?2026h${s}${this.at(this.row)}\x1b[?2026l`);
  }
  /** While the user types, only the part under the name may move. */
  typing(on) {
    if (this.on) this.out.write(on ? `\x1b[${HEAD + 1};${this.height}r${this.at(this.row, this.w + 1)}` : "\x1b[r");
    if (!on) this.paint();
  }
  clear() {
    if (!this.on) return void this.out.write("\x1b[2J\x1b[3J\x1b[H");
    Object.assign(this, { lines: [""], rows: [""], sides: [null], w: 0, top: 0, style: "" });
    this.out.write("\x1b[3J");
    this.paint();
    this.out.write(this.at(this.row));
  }
  end() {
    if (!this.on) return;
    this.on = false;
    this.out.off("resize", this.resized);
    this.out.write(`\x1b[r\x1b[0m\x1b[?25h${this.at(Math.min(this.height, this.row))}`);
  }
}
