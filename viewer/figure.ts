let place = "en-US";
/** French writes 14,5; the others here 14.5. */
export const numbersOf = (lang?: string) => { place = lang === "fr" ? "fr-FR" : "en-US"; };
/** The figures of the charts. The fonts have no narrow space. */
export const nice = (v: number) => v.toLocaleString(place, { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 }).replace(/\u202f/g, "\u00a0");

/** A figure that counts up, written as the user wrote it: "19,8 millions", "1,250", "1 250 000,50 DH", "62%". `share`: 0 to 1; at 1 it is the text itself. */
export function counted(value: string, share: number): { raw: number; shown: string } {
  const m = value.match(/^([^\d-]*)(-?\d(?:[\d.,\s]*\d)?)(.*)$/s);
  if (!m) return { raw: NaN, shown: value };
  const n = m[2], last = Math.max(n.lastIndexOf(","), n.lastIndexOf(".")), sign = n[last], after = n.length - last - 1;
  // The last sign is the decimal one, unless it comes several times, or a comma stands before three digits (1,250).
  const decimal = last > 0 && n.split(sign).length === 2 && !/\s/.test(n.slice(last)) && (after !== 3 || (sign === "." && !n.includes(",")) || /^-?0[.,]/.test(n) || /[.,\s]/.test(n.slice(0, last)));
  const whole = decimal ? n.slice(0, last) : n, dec = decimal ? after : 0, group = whole.match(/[.,\s]/)?.[0] ?? "";
  const raw = Number(`${whole.replace(/[.,\s]/g, "")}${dec ? `.${n.slice(last + 1)}` : ""}`);
  if (share >= 1 || !Number.isFinite(raw) || /^-?0\d/.test(n)) return { raw, shown: value };
  const [a, b] = Math.abs(raw * Math.max(0, share)).toFixed(dec).split(".");
  return { raw, shown: `${m[1]}${raw < 0 ? "-" : ""}${group ? a.replace(/\B(?=(\d{3})+$)/g, group) : a}${b ? sign + b : ""}${m[3]}` };
}
