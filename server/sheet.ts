/**
 * The white sheet of a drawing program, found in the picture of its window: many programs (Paint of Windows 11) do not say where it is.
 */
export interface Area { x: number; y: number; w: number; h: number }
/** data: RGBA. The largest white surface, with what is drawn on it; null when there is none that is large enough. */
export function sheetIn(data: ArrayLike<number>, width: number, height: number): Area | null {
  const C = 6, cols = Math.floor(width / C), rows = Math.floor(height / C), white = new Uint8Array(cols * rows);
  const pure = (x: number, y: number) => { const i = (y * width + x) * 4; return data[i] >= 252 && data[i + 1] >= 252 && data[i + 2] >= 252; };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) white[r * cols + c] = pure(c * C + 1, r * C + 1) && pure(c * C + 4, r * C + 4) && pure(c * C + 1, r * C + 4) && pure(c * C + 4, r * C + 1) ? 1 : 0;
  const seen = new Uint8Array(cols * rows);
  let best: { n: number; l: number; t: number; r: number; b: number } | null = null;
  for (let s = 0; s < white.length; s++) {
    if (!white[s] || seen[s]) continue;
    const all = [s], a = { n: 0, l: cols, t: rows, r: 0, b: 0 };
    seen[s] = 1;
    while (all.length) {
      const p = all.pop()!, c = p % cols, r = (p - c) / cols;
      a.n++; a.l = Math.min(a.l, c); a.r = Math.max(a.r, c); a.t = Math.min(a.t, r); a.b = Math.max(a.b, r);
      for (const [q, ok] of [[p - 1, c > 0], [p + 1, c < cols - 1], [p - cols, r > 0], [p + cols, r < rows - 1]] as const) if (ok && white[q] && !seen[q]) (seen[q] = 1), all.push(q);
    }
    if (!best || a.n > best.n) best = a;
  }
  if (!best) return null;
  // A little inside its edge: there are the handles that change its size.
  const x = best.l * C + C, y = best.t * C + C, w = (best.r - best.l - 1) * C, h = (best.b - best.t - 1) * C;
  return w >= 150 && h >= 100 && best.n * C * C >= width * height * 0.04 ? { x, y, w, h } : null;
}
/** The program draws on a sheet. */
export const PAINTS = /^(mspaint|paintdotnet|krita|gimp[\w.-]*|photoshop|clipstudiopaint|mypaint)$/i;
/** "Draw a house": a drawing with the mouse. Not a chart or a scheme that is made as a file. */
export const drawAsk = (t: string) => /\b(?:draw|sketch|doodle|paint (?:an?|the|me|some)|dessine[rz]?|dessin|trace[rz]?)\b|(?<!\p{L})(?:ا?رسم|أرسم|رسم ليا)(?!\p{L})/iu.test(t) && !/رسم بياني/.test(t);
export const DRAW_HOW = `(To draw in Paint: no number of a sheet is needed. {do: "draw", strokes} finds the white sheet itself, 0,0 = its top left, 100,100 = its bottom right. Draw it large and with its parts: a house = walls, a roof, a door, windows, a chimney with smoke, the ground, a sun, 10 to 30 strokes, each thing at its right place. Before: click a brush or the pencil, and a colour, by their [e…] numbers; several clicks and draws go in one call. To fill a closed shape: click the tool that fills and a colour, then a stroke of ONE place inside the shape, [[50, 60]]. The answer says how much of the lines is seen on the sheet: nothing seen = nothing drawn, so choose the tool and draw again. A chart: {do: "put", chart: {…}}, never by hand.)`;
