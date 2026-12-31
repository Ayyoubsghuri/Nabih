/**
 * What a table or a series of lines means, so that each value stays with its own name and its own person:
 * a list (names of the columns on the first line, or on two), a form ("Nom | Alami", also several per line),
 * a table turned on its side (one person per column), or cards written as "Nom : Alami" lines.
 */
import { normValue } from "./files.ts";

export interface Shape {
  rows: string[][];
  /** Cells that only repeat the one at their left (merged cells): line → columns. */
  joined?: Map<number, Set<number>>;
  /** Lines marked as titles of columns in the file, or all in bold. */
  heads?: Set<number>;
  /** The first cell of the lines is in bold and the others are not. */
  labels?: boolean;
}
/** One thing the table speaks of. pairs = null: the names of the values are not known. */
export interface Rec { from: number; to: number; pairs: Array<[string, string]> | null; cells: string[]; section: string; card: boolean }
/** top: the lines above the names of the columns (letterhead, title of the list). */
export interface Read { recs: Rec[]; names: string[] | null; kind: "list" | "form" | "turned"; top?: Rec[]; start?: number }

const CORE = `n nr no num numero numeros matricule code id cni passeport nom noms prenom prenoms cin cnie cne cnss ppr rib tel telephone gsm portable fax mail email courriel adresse date dates lieu commune communes province region cercle caidat pachalik
douar quartier ville pays fonction poste profession metier emploi occupation grade cadre echelle echelon service division departement direction etablissement ecole niveau diplome specialite sexe genre age nationalite situation etat montant prix
total quantite unite objet sujet reference ref designation intitule libelle description observation observations remarque remarques note signature annee mois jour heure duree debut fin budget cout superficie surface population parti candidat
pere mere conjoint enfants naissance recrutement type categorie statut responsable chef president beneficiaire titulaire
name names surname firstname lastname phone mobile address birth city country job title role department gender amount price quantity subject year month day status person category
الاسم اسم النسب نسب اللقب الرقم رقم ر البطاقه بطاقه بطاقته الهاتف هاتف العنوان عنوان السكن السكني تاريخ التاريخ مكان المكان الجماعه جماعه العماله الاقليم اقليم الجهه الدائره دائره القياده قياده الباشويه الدوار دوار الحي المدينه
المهنه مهنه الوظيفه وظيفه الصفه صفه الاطار الدرجه درجه السلم الرتبه المصلحه القسم المديريه المؤسسه المدرسه المستوي الشهاده التخصص الجنس السن العمر الجنسيه الحاله المبلغ مبلغ الثمن المجموع العدد عدد الكميه الوحده الموضوع المرجع البيان
التعيين الوصف الملاحظات ملاحظات ملاحظه التوقيع السنه الشهر اليوم الساعه المده البدايه النهايه الميزانيه الكلفه المساحه السكان الحزب المرشح الاب الام الازدياد الولاده النوع الصنف المسؤول الرئيس المستفيد التاجير`.split(/\s+/);
const MORE = `de du des d l la le les et ou en a au of and the or full first last complet complete nationale national familiale familial personnel administratif administrative electronique postale postal tel fixe principal actuel actuelle nr identite carte identity card number family marital
civil civile mdh dh dhs ans m2 km2 ha et/ou الكامل العائلي الشخصي الوطنيه الوطني للتعريف التعريف الالكترونيه الالكتروني الترتيبي التسلسلي التاجير العائليه المدنيه و او ب ت من الي في رت مم المحمول النقال البريد البريدي الاداريه الاداري الترابيه الحضريه القرويه المهنيه الصحيه التوظيف الميلاد`.split(/\s+/);
const core = new Set(CORE), all = new Set([...CORE, ...MORE]);
const memo = new Map<string, boolean>();
/** "Nom", "Date de naissance", "رقم البطاقة الوطنية": a name of a value, not a value. */
export function isLabel(s: string): boolean {
  if (!s || s.length > 60) return false;
  let r = memo.get(s);
  if (r === undefined) {
    const t = normValue(s).normalize("NFD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    r = t.length > 0 && t.length <= 8 && t.every((w) => all.has(w)) && t.some((w) => core.has(w));
    if (memo.size > 20000) memo.clear();
    memo.set(s, r);
  }
  return r;
}
const KV = /^[\s•▪◦●*–-]*([^:：\t]{1,45}?)\s*[:：]\s*(\S[\s\S]*)$/;
/** "Nom : Alami" → its two sides; also several on one line, separated by tabs, wide spaces, ";" or "|". */
export function pairsOf(line: string): Array<[string, string]> | null {
  const parts = line.split(/\t+| {3,}|;| \| /).map((x) => x.trim()).filter(Boolean);
  // "Nom :<tab>Alami"
  for (let i = 0; i < parts.length - 1; i++) if (/[:：]$/.test(parts[i])) parts.splice(i, 2, `${parts[i]} ${parts[i + 1]}`);
  let out: Array<[string, string]> = [];
  for (const x of parts) {
    const m = KV.exec(x);
    if (!m || !/\p{L}/u.test(m[1]) || /^\/\//.test(m[2])) return null;
    // "Nom : Alami Prénom : Ahmed" with simple spaces between them.
    const more: Array<[string, string]> = [];
    let [k, v] = [m[1].trim(), m[2].trim()];
    for (let n; (n = /^(\S[\s\S]*?)\s+((?:\S+\s+){0,3}?\S+?)\s*[:：]\s*(\S[\s\S]*)$/.exec(v)) && isLabel(n[2]); ) {
      more.push([k, n[1]]);
      [k, v] = [n[2], n[3]];
    }
    more.push([k, v]);
    out = out.concat(more);
  }
  return out.length ? out : null;
}
const clean = (k: string) => k.replace(/\s*[:：]\s*$/, "").replace(/\s+/g, " ").trim();
const same = (k: string) => normValue(clean(k)).replace(/\s+/g, " ");

/** Cuts a series of pairs where a name comes back: that is the next person. */
export function cards<T>(items: Array<{ pairs: Array<[string, string]>; at: T }>): Array<Array<{ pair: [string, string]; at: T }>> {
  const out: Array<Array<{ pair: [string, string]; at: T }>> = [];
  let seen = new Set<string>();
  const first = items[0]?.pairs[0] ? same(items[0].pairs[0][0]) : "";
  for (const { pairs, at } of items) for (const pair of pairs) {
    const k = same(pair[0]);
    // Two telephones one after the other belong to the same person.
    const last = out[out.length - 1]?.slice(-1)[0];
    if (!out.length || (k && seen.has(k) && (k === first || same(last!.pair[0]) !== k))) {
      out.push([]);
      seen = new Set();
    }
    seen.add(k);
    out[out.length - 1].push({ pair, at });
  }
  return out;
}

const digits = (s: string) => /\d{3,}/.test(s) || /^[\d\s.,%/-]+$/.test(s.trim());
const year = (s: string) => /^\s*(19|20)\d\d\s*$/.test(s);
const share = (l: string[], f: (s: string) => boolean) => (l.length ? l.filter(f).length / l.length : 0);

/** A number, a date, a telephone or the number of a card: never the name of a column, unlike "Montant 2023-2024". */
const value = (s: string) => /^\p{L}{0,3}[\s.-]?\d[\d\s.,:/%()+-]*(dhs?|mad|m2|km2?|ha|درهم)?$/iu.test(s.trim());
/** What the columns hold: d date, i number of a card, n number, t text, - nothing. */
export function kindsOf(rows: string[][], width: number): string {
  let out = "";
  for (let c = 0; c < width; c++) {
    const l = rows.slice(0, 300).map((r) => r[c]?.trim() ?? "").filter(Boolean);
    const most = (re: RegExp) => share(l, (v) => re.test(v)) >= 0.7;
    out += !l.length ? "-" : most(/^(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{4}-\d\d?-\d\d?)/) ? "d" : most(/^\p{L}{1,3}[\s.-]?\d{3,}$/u) ? "i" : share(l, value) >= 0.7 ? "n" : "t";
  }
  return out;
}
const widthOf = (rows: string[][]) => rows.reduce((n, r) => Math.max(n, r.length), 0);
/** Without the columns that are empty at the end. */
const filledWidth = (rows: string[][]) => rows.reduce((n, r) => { let k = r.length; while (k > n && !r[k - 1]?.trim()) k--; return Math.max(n, k); }, 0);

export function readTable(t: Shape, before?: string[] | null): Read {
  const { rows } = t;
  const width = widthOf(rows);
  const isJoined = (i: number, c: number) => Boolean(t.joined?.get(i)?.has(c));
  const own = (i: number) => rows[i].map((v, c) => ({ v: v.trim(), c })).filter((x) => x.v && !isJoined(i, x.c));
  const titled = (i: number) => width > 1 && own(i).length === 1 && (rows[i].filter((v) => v.trim()).length === rows[i].length || (width > 2 && own(i)[0].c === 0)) && !digits(own(i)[0].v);

  // ---- cells that hold both: "Nom : Alami"
  const sample = rows.slice(0, 200);
  const some = sample.flatMap((_, i) => own(i).map((x) => x.v));
  const inside = share(some, (v) => Boolean(pairsOf(v)?.some(([k]) => isLabel(k))));
  // ---- a form: names of values down the first column
  const dots = Array.from({ length: width }, (_, c) => rows.length > 0 && rows.every((r) => /^[\s:：-]*$/.test(r[c] ?? "")));
  const cols = dots.map((d, c) => (d ? -1 : c)).filter((c) => c >= 0);
  const column = (c: number) => sample.flatMap((r, i) => (r[c]?.trim() && !titled(i) && !isJoined(i, c) ? [r[c]] : []));
  const label = (s: string) => isLabel(s) || /[:：]\s*$/.test(s);
  const byCol = cols.map((c) => share(column(c), label));
  const head0 = sample.findIndex((_, i) => own(i).length >= 2);
  const across = head0 < 0 ? 0 : share(own(head0).slice(1).map((x) => x.v), label);
  const down = column(cols[0] ?? 0);
  const formed = cols.length >= 2 && down.length >= 2 && across < 0.99 && !t.heads?.has(head0) && (byCol[0] >= 0.6 || (Boolean(t.labels) && cols.length === 2 && down.every((x) => !digits(x))));
  if (inside >= 0.6 || formed) {
    const third = cols.length >= 3 && !rows.some((_, i) => t.joined?.has(i)) && byCol.slice(1).every((x) => x < 0.4);
    if (inside < 0.6 && third && rows.length <= 60) {
      // One person per column.
      const recs = cols.slice(1).map((c): Rec => ({
        from: 0, to: rows.length - 1, section: "", card: true, cells: rows.map((r) => r[c] ?? ""),
        pairs: rows.flatMap((r): Array<[string, string]> => (r[c]?.trim() && r[cols[0]]?.trim() ? [[clean(r[cols[0]]), r[c].trim()]] : [])),
      })).filter((r) => r.pairs!.length);
      return { recs, names: null, kind: "turned" };
    }
    const recs: Rec[] = [];
    let items: Array<{ pairs: Array<[string, string]>; at: number }> = [];
    let section = "";
    const flush = () => {
      for (const card of cards(items)) recs.push({ from: card[0].at, to: card[card.length - 1].at, section, card: true, cells: card.flatMap((x) => x.pair), pairs: card.map((x) => x.pair) });
      items = [];
    };
    const labelCol = new Set(cols.filter((_, k) => byCol[k] >= 0.5 || k === 0));
    rows.forEach((_, i) => {
      if (titled(i) && !pairsOf(own(i)[0].v) && !label(own(i)[0].v)) {
        flush();
        section = own(i)[0].v;
        return;
      }
      const list = own(i).filter((x) => !dots[x.c]);
      // "Fiche n° 2" alone, just before the first name comes back.
      if (list.length === 1 && list[0].c === 0 && !isLabel(list[0].v) && items.length && same(rows[i + 1]?.[cols[0]] ?? "") === same(items[0].pairs[0][0])) {
        flush();
        section = list[0].v;
        return;
      }
      const pairs: Array<[string, string]> = [];
      for (let k = 0; k < list.length; k++) {
        const x = list[k];
        const both = pairsOf(x.v);
        if (both) pairs.push(...both.map(([a, b]): [string, string] => [clean(a), b]));
        else if (labelCol.has(x.c) || label(x.v)) {
          const next = list[k + 1];
          if (next && !label(next.v) && !(labelCol.has(next.c) && next.c - x.c > 1)) {
            pairs.push([clean(x.v), next.v]);
            k++;
          } else pairs.push([clean(x.v), ""]);
        } else if (pairs.length) pairs[pairs.length - 1][1] = [pairs[pairs.length - 1][1], x.v].filter(Boolean).join(", ");
        else pairs.push(["", x.v]);
      }
      if (pairs.length) items.push({ pairs, at: i });
    });
    flush();
    return { recs, names: null, kind: "form" };
  }

  // ---- a list: where are the names of its columns?
  let names: string[] | null = null;
  let start = 0;
  let section = "";
  let h = 0;
  while (h < Math.min(rows.length, 60) && (own(h).length < 2 || titled(h))) h++;
  const columns = filledWidth(rows);
  /** Words over columns of dates, numbers and cards. */
  const overValues = (i: number): boolean => {
    const v = own(i);
    if (columns < 3 || v.length < 2 || v.length < columns * 0.6 || v.some((x) => x.v.length > 90)) return false;
    const below = rows.slice(i + 1, i + 301).filter((r) => r.filter((x) => x.trim()).length > 1);
    if (!below.length) return false;
    const kinds = kindsOf(below, columns);
    let over = 0, of = 0;
    for (let c = 0; c < columns; c++) if (/[din]/.test(kinds[c])) {
      const x = rows[i][c]?.trim() ?? "";
      of++;
      if (year(x) && below.filter((r) => year(r[c] ?? "")).length < below.length / 2) continue;
      if (value(x)) return false;
      if (/\p{L}|°|#/u.test(x)) over++;
    }
    return over > 0 && over >= of / 2 && !v.some((x) => value(x.v) && !year(x.v));
  };
  const heading = (i: number): boolean => {
    const v = own(i).map((x) => x.v);
    if (v.length < 2 || v.some((x) => x.length > 90)) return false;
    if (t.heads?.has(i) || overValues(i)) return true;
    if (share(v, isLabel) >= 0.5 && !v.some(value)) return true;
    if (v.some((x) => digits(x) && !year(x)) || (own(i)[0].c === 0 && year(v[0]))) return false;
    if (share(v, isLabel) >= 0.5) return true;
    const below = rows.slice(i + 1, i + 2000);
    if (!below.length) return false;
    if (width === 2) return below.length >= 3 && below.every((r) => !r[1]?.trim() || digits(r[1]));
    // The commune of the first person comes back lower down; the name of a column does not.
    return new Set(v).size === v.length && rows[i].filter((x) => x.trim()).length >= width * 0.6 && !own(i).some((x) => below.some((r) => r[x.c]?.trim() === x.v));
  };
  // Words over groups of columns, then the names themselves.
  if (h < rows.length && !t.joined?.get(h)?.size && !heading(h)) for (let k = h + 1; k < Math.min(h + 4, rows.length); k++)
    if (own(k).length > own(h).length && !own(k).some((x) => digits(x.v)) && share(own(k).map((x) => x.v), isLabel) >= 0.5) {
      h = k;
      break;
    }
  // The same in a file that does not tell which cells are merged.
  if (h + 1 < rows.length && !t.joined?.get(h)?.size && own(h).length < columns * 0.6 && own(h + 1).length > own(h).length && overValues(h + 1)) h++;
  // Under a letterhead ("Ministère… | N° 1234"), as long as no person comes before.
  if (h < rows.length && !heading(h)) for (let k = h; k < Math.min(rows.length, h + 40); k++) {
    const v = own(k);
    if (overValues(k)) {
      h = k;
      break;
    }
    if (v.length >= Math.max(2, columns * 0.6) && v.some((x) => value(x.v))) break;
  }
  if (h < rows.length && heading(h)) {
    names = rows[h].map(clean);
    start = h + 1;
    // A second line of names under merged ones: "Contact" over "Téléphone | Adresse".
    while (start < rows.length && t.joined?.get(start - 1)?.size) {
      const sure = overValues(start);
      const up = start - 1, wide = (c: number) => isJoined(up, c) || isJoined(up, c + 1);
      const r = rows[start];
      if (r.length !== rows[up].length || !r.some((v, c) => wide(c) && v.trim()) || (!sure && (r.some((v, c) => digits(v) && !year(v) && !t.heads?.has(start)) || r.some((v, c) => !wide(c) && v.trim() && v !== rows[up][c] && !isLabel(v))))) break;
      const under = own(start).filter((x) => wide(x.c)).map((x) => x.v);
      if (!sure && !t.heads?.has(start) && share(under, (v) => isLabel(v) || year(v)) < 0.5) break;
      names = names.map((n, c) => {
        const v = clean(r[c]);
        return !v || v === n ? n : !n || (sure || share(under, isLabel) >= 0.99) && new Set(under).size === under.length ? v : `${n} ${v}`;
      });
      start++;
    }
  } else if (before && before.length >= columns && before.length <= width) names = [...before, ...Array<string>(width - before.length).fill("")];
  if (names && h > 0 && start > 0) section = "";
  const titleRow = names ? rows[start - 1]?.join("\u0001") : "";
  const recs: Rec[] = [];
  for (let i = start; i < rows.length; i++) {
    const list = own(i);
    if (!list.length) continue;
    if (titled(i)) {
      section = list[0].v;
      continue;
    }
    // The names of the columns again, at the top of the next page.
    if (start > 0 && rows[i].join("\u0001") === titleRow) continue;
    const fits = names && rows[i].length === names.length;
    recs.push({
      from: i, to: i, section, card: false, cells: list.map((x) => x.v),
      pairs: fits ? list.map(({ v, c }): [string, string] => {
        const n = [names![c]];
        for (let k = c + 1; k < rows[i].length && isJoined(i, k); k++) if (names![k] && !n.includes(names![k])) n.push(names![k]);
        return [n.filter(Boolean).join(" / ") || `column ${c + 1}`, v];
      }) : null,
    });
  }
  const top = rows.slice(0, start && h).flatMap((_, i): Rec[] => (own(i).length ? [{ from: i, to: i, section: "", card: false, cells: own(i).map((x) => x.v), pairs: null }] : []));
  return { recs, names, kind: "list", top, start };
}

const flatLine = (s: string) => s.replace(/\s+/g, " ").trim();
/** "[Service social] Nom = Alami; CIN = Q1" */
export const recText = (r: Rec, title = "") =>
  `${r.section || title ? `[${[title, r.section].filter(Boolean).map(flatLine).join(" — ")}] ` : ""}${r.pairs ? r.pairs.map(([k, v]) => (k ? `${k} = ${flatLine(v) || "(empty)"}` : flatLine(v))).join("; ") : r.cells.map(flatLine).join(" | ")}`;

/**
 * Reads the tables of a document one after the other. A table cut by a page, or by the signatures at the bottom of each page,
 * has the names of its columns only the first time; they can also be in a small table just above, or at the top of the pages.
 */
export function tableReader(above: string[][] = []) {
  const seen: Array<{ names: string[]; kinds: string }> = [];
  let last: string[] | null = null, gap = 0;
  const find = (rows: string[][]): string[] | null => {
    const w = filledWidth(rows), wide = widthOf(rows);
    if (gap <= 2 && last && last.length >= w && last.length <= wide) return last;
    const k = kindsOf(rows, w);
    // The same sorts of values in the same places.
    if (w >= 3 && (/[di]/.test(k) || k.replace(/[^n]/g, "").length > 1)) for (const s of [...seen].reverse())
      if (s.names.length === w && [...k].every((x, i) => x === s.kinds[i] || x === "-" || s.kinds[i] === "-")) return s.names;
    return above.find((a) => a.length === w) ?? null;
  };
  return {
    text: () => void gap++,
    table(t: Shape): Read {
      const r = readTable(t, find(t.rows));
      last = r.names;
      gap = 0;
      const one = t.rows.length === 1 && !last ? t.rows[0].map(clean) : [];
      if (one.length >= 3 && new Set(one).size === one.length && one.every((v) => /\p{L}/u.test(v) && v.length < 60 && !value(v)) && (one.length > 3 || one.some(isLabel))) last = one;
      else if (r.names) {
        const w = r.names.length - [...r.names].reverse().findIndex(Boolean);
        seen.push({ names: r.names.slice(0, w), kinds: kindsOf(t.rows.slice(r.start), w) });
      }
      return r;
    },
  };
}

/** The table as one line of names and one line per person, for Excel. */
export function asGrid(t: Shape, r: Read = readTable(t)): string[][] {
  if (r.kind === "list") {
    // No names at all: the first person must not become the title of the columns.
    if (!r.names) return t.rows[0]?.some((v) => digits(v) && !year(v)) ? [t.rows[0].map((_, i) => `col_${i + 1}`), ...t.rows] : t.rows;
    const parts = r.recs.some((x) => x.section);
    // Without the columns that have no name and no value, at the end.
    let w = r.names.length;
    while (w > 1 && !r.names[w - 1] && !r.recs.some((x) => t.rows[x.from][w - 1]?.trim())) w--;
    return [[...r.names.slice(0, w), ...(parts ? ["Section"] : [])], ...r.recs.map((x) => [...t.rows[x.from].slice(0, w), ...(parts ? [x.section] : [])])];
  }
  const names: string[] = [];
  for (const x of r.recs) for (const [k] of x.pairs ?? []) if (!names.includes(k)) names.push(k);
  return [names, ...r.recs.map((x) => names.map((n) => (x.pairs ?? []).filter(([k]) => k === n).map(([, v]) => v).join(", ")))];
}

// ------------------------------------------------------------------ a whole document
/** Rows as a Markdown table. */
export const mdRows = (rows: string[][]) => {
  const l = (r: string[]) => `| ${r.map((c) => c.replace(/\|/g, "/")).join(" | ")} |`;
  return [l(rows[0]), l(rows[0].map(() => "---")), ...rows.slice(1).map(l)].join("\n");
};
/** figure: the data of a chart or of a map, not a table of the file. */
export type Block = { text: string; at?: string; kind?: string } | (Shape & { at?: string; figure?: boolean });
/** note: how its table begins, when the names of its columns are not known. */
export interface Unit { where: string; text: string; shown: string; row: boolean; plain: string; note?: string }
export const noteOf = (r: Read, t: Shape, above = "") =>
  r.kind === "list" && !r.names && t.rows.length > 1 && widthOf(t.rows) > 2 ? `(the names of these columns were not recognized; ${above ? `above the table: "${flatLine(above).slice(0, 200)}"; ` : ""}the table begins: ${t.rows.slice(0, 2).map((x) => x.map(flatLine).join(" | ").slice(0, 300)).join(" // ")})` : undefined;

/** Lines written in columns with tabs are a table too. */
function tabTables(blocks: Block[]): Block[] {
  const out: Block[] = [];
  let run: Array<{ text: string; at?: string; cells: string[] }> = [];
  const flush = () => {
    const n = new Map<number, number>();
    for (const r of run) n.set(r.cells.length, (n.get(r.cells.length) ?? 0) + 1);
    const [w, most] = [...n].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
    const form = w === 2 && share(run.map((r) => r.cells[0]), isLabel) >= 0.6;
    if (run.length >= 3 && (w >= 3 || form) && most >= run.length * 0.6) out.push({ rows: run.map((r) => r.cells), at: run[0].at });
    else for (const { text, at } of run) out.push({ text, at });
    run = [];
  };
  for (const b of blocks) {
    if ("text" in b && !b.text.includes("\n")) {
      const cells = b.text.split(/\t+| {3,}/).map((c) => c.trim());
      if (cells.length >= 2 && !cells.some((c) => /[:：]/.test(c) && pairsOf(c)) && !cells.some((c) => /[:：]$/.test(c))) {
        run.push({ text: b.text, at: b.at, cells });
        continue;
      }
    }
    flush();
    out.push(b);
  }
  flush();
  return out;
}

/** Every paragraph, person and line of table of a document, each complete in itself. */
export function unitsOf(source: Block[], above: string[][] = []): { units: Unit[]; about: string[]; tables: number; paragraphs: number } {
  const units: Unit[] = [];
  const about: string[] = [];
  let para = 0, table = 0;
  const reader = tableReader(above);
  interface Line { text: string; where: string; n: number; pairs: Array<[string, string]> | null }
  let lines: Line[] = [];
  const say = (where: string, text: string) => units.push({ where, text, shown: text, row: false, plain: text });
  /** A short line just above ("Ahmed Alami", "Fiche n° 3") is the title of what follows. */
  const takeTitle = () => {
    const u = units[units.length - 1];
    if (!u || u.row || u.text.length > 80 || u.text.includes("\n") || /[.;:!?؟]$/.test(u.text)) return "";
    units.pop();
    return u.text;
  };
  const flush = () => {
    for (let i = 0; i < lines.length; ) {
      let j = i;
      while (j < lines.length && lines[j].pairs) j++;
      const run = lines.slice(i, j);
      const count = run.reduce((n, l) => n + l.pairs!.length, 0);
      if (count >= 2 && run.some((l) => l.pairs!.some(([k]) => isLabel(k)))) {
        const list = cards(run.map((l) => ({ pairs: l.pairs!, at: l })));
        list.forEach((card, k) => {
          const [a, b] = [card[0].at, card[card.length - 1].at];
          const title = k ? "" : takeTitle();
          const text = card.map((x) => `${x.pair[0]} = ${flatLine(x.pair[1])}`).join("; ");
          units.push({ where: a.n === b.n || !a.where.endsWith(` ${a.n}`) || /^page/.test(a.where) ? a.where : `${a.where}-${b.n}`, text: `${title} ${text}`, shown: `${title ? `[${title}] ` : ""}${text}`, row: true, plain: `${title ? `${title}\n` : ""}${card.map((x) => `${x.pair[0]} : ${x.pair[1]}`).join("\n")}` });
        });
        i = j;
      } else {
        // The lines of one paragraph stay together.
        let k = i + 1;
        while (k < lines.length && lines[k].n === lines[i].n && (k < j || !lines[k].pairs)) k++;
        say(lines[i].where, lines.slice(i, k).map((l) => l.text).join("\n"));
        i = k;
      }
    }
    lines = [];
  };
  for (const b of tabTables(source)) {
    if ("text" in b) {
      para++;
      reader.text();
      for (const x of b.text.split("\n")) if (x.trim()) lines.push({ text: x, where: b.at ?? `paragraph ${para}`, n: para, pairs: pairsOf(x) });
      continue;
    }
    flush();
    const t = ++table;
    const r = reader.table(b);
    const above = units[units.length - 1], note = noteOf(r, b, above && !above.row ? above.text : "");
    for (const x of r.top ?? []) units.push({ where: b.at ?? `table ${t}, line ${x.from + 1}`, text: x.cells.join(" | "), shown: recText(x), row: true, plain: x.cells.join(" | ") });
    const title = r.kind !== "list" && r.recs.length === 1 ? takeTitle() : "";
    for (const x of r.recs) {
      const shown = recText(x, title);
      units.push({
        where: b.at ?? `table ${t}, ${r.kind === "turned" ? `column of ${flatLine(x.pairs?.[0]?.[1] ?? "").slice(0, 30)}` : x.from === x.to ? `line ${x.from + 1}` : `lines ${x.from + 1}-${x.to + 1}`}`,
        text: `${title} ${x.section} ${x.pairs ? x.pairs.map(([k, v]) => (x.card ? `${k} ${v}` : v)).join(" | ") : x.cells.join(" | ")}`, shown, row: true, plain: x.cells.join(" | "), note,
      });
    }
    if (t <= 30) about.push(`table ${t}: ${r.recs.length} ${r.kind === "list" ? "lines" : "forms or persons"}${r.names ? `, columns: ${r.names.filter(Boolean).slice(0, 40).join(" | ")}` : r.kind === "list" ? ` of ${b.rows[0]?.length ?? 0} cells, columns without names` : `, with: ${[...new Set(r.recs[0]?.pairs?.map(([k]) => k))].slice(0, 40).join(" | ")}`}`);
  }
  flush();
  return { units, about, tables: table, paragraphs: para };
}

/** The document for a model: every value with its name. */
export const readable = (units: Unit[]) => units.map((u, i) => `${i && u.row !== units[i - 1].row ? "\n" : ""}${u.row ? `- ${u.shown}` : u.shown}`).join("\n");
