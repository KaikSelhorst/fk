// A font's fallback, fitted (fk's plugin, at build time and in fk dev): what
// an app's @font-face shows before its font arrives, with the font's own
// metrics, so the text does not move when the font comes in. Read from the
// font file without a package: woff2 (Brotli, Bun's own), woff (zlib), ttf
// and otf. The fallback is a face over a font every system has (Arial, or
// Courier New for a monospaced font) with `size-adjust` (the font's average
// width against it, over the letters of English text) and the font's
// ascent, descent and line gap.
import { brotliDecompressSync, inflateSync } from "node:zlib";

/** What the fallback needs from a font. */
export interface FontMetrics {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  lineGap: number;
  /** the average advance of English text's letters and spaces, by their frequency (units) */
  width: number | null;
  mono: boolean;
}

// woff2's known tables, by their index in its directory
const TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT",
  "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH",
  "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar",
  "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill",
];

/**
 * Each character's frequency in running English text, per 1000 characters:
 * the lowercase letters and the space most of it, then capitals, commas and
 * periods, digits (a text's own mix: what a fallback's width must match).
 */
const FREQ: Record<string, number> = {
  " ": 170, e: 98, t: 71, a: 62, o: 59, i: 55, n: 55, s: 51, r: 48, h: 46, l: 32, d: 31, u: 22, c: 21, m: 19, f: 18, w: 16, g: 15,
  y: 15, p: 14, b: 11, v: 8, k: 5.5, x: 1.4, j: 1.1, q: 0.8, z: 0.6,
  T: 3.5, I: 2.5, A: 2.2, S: 2, C: 1.6, M: 1.4, B: 1.1, P: 1.1, H: 1, W: 1, E: 1, D: 1, R: 1, F: 0.9, N: 0.9, L: 0.9, G: 0.7, O: 0.7,
  J: 0.3, K: 0.3, U: 0.3, V: 0.3, Y: 0.3, Q: 0.1, X: 0.1, Z: 0.1,
  ",": 10, ".": 9, "-": 2, "'": 2, '"': 1, "(": 0.5, ")": 0.5, ":": 0.5,
  "0": 0.6, "1": 0.6, "2": 0.5, "3": 0.4, "4": 0.4, "5": 0.4, "6": 0.3, "7": 0.3, "8": 0.3, "9": 0.4,
};
/** Arial's advances for those characters, per 1000 units (Helvetica's metrics, which Arial keeps). */
const ARIAL: Record<string, number> = {
  " ": 278, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556,
  p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667,
  Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  ",": 278, ".": 278, "-": 333, "'": 191, '"': 355, "(": 333, ")": 333, ":": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
};
const weighted = (width: (c: string) => number | null): number | null => {
  let sum = 0;
  let total = 0;
  for (const c in FREQ) {
    const w = width(c);
    if (w === null) return null;
    sum += w * FREQ[c]!;
    total += FREQ[c]!;
  }
  return sum / total;
};
const ARIAL_AVG = weighted((c) => ARIAL[c]!)! / 1000;
/** Courier New: every character 1229 of 2048. */
const COURIER_AVG = 1229 / 2048;

/** A font file's tables, by tag (null: not a font fk reads). */
export function tablesOf(buf: Uint8Array): Map<string, DataView> | null {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = new Map<string, DataView>();
  const sig = buf.length >= 4 ? v.getUint32(0) : 0;
  if (sig === 0x774f4632) {
    // woff2: a directory, then every table in one Brotli stream
    const count = v.getUint16(12);
    const compressed = v.getUint32(20);
    let p = 48;
    const base128 = () => {
      let n = 0;
      for (let k = 0; k < 5; k++) {
        const b = buf[p++]!;
        n = n * 128 + (b & 0x7f);
        if (!(b & 0x80)) return n;
      }
      throw new Error("bad woff2");
    };
    const dir: { tag: string; length: number }[] = [];
    for (let t = 0; t < count; t++) {
      const flags = buf[p++]!;
      let tag = TAGS[flags & 0x3f]!;
      if ((flags & 0x3f) === 0x3f) {
        tag = String.fromCharCode(buf[p]!, buf[p + 1]!, buf[p + 2]!, buf[p + 3]!);
        p += 4;
      }
      const version = (flags >> 6) & 3;
      let length = base128();
      // glyf and loca are transformed unless version 3; any other table, when its version is not 0
      const transformed = tag === "glyf" || tag === "loca" ? version !== 3 : version !== 0;
      if (transformed) length = base128();
      // (a transformed hmtx is not the table: left out, no width then)
      dir.push({ tag: transformed && tag === "hmtx" ? "" : tag, length });
    }
    const data = brotliDecompressSync(buf.subarray(p, p + compressed));
    let off = 0;
    for (const t of dir) {
      if (t.tag !== "") out.set(t.tag, new DataView(data.buffer, data.byteOffset + off, t.length));
      off += t.length;
    }
    return out;
  }
  if (sig === 0x774f4646) {
    // woff: a directory, each table zlib'd when smaller
    const count = v.getUint16(12);
    for (let t = 0; t < count; t++) {
      const e = 44 + t * 20;
      const tag = String.fromCharCode(buf[e]!, buf[e + 1]!, buf[e + 2]!, buf[e + 3]!);
      const offset = v.getUint32(e + 4);
      const comp = v.getUint32(e + 8);
      const orig = v.getUint32(e + 12);
      const raw = buf.subarray(offset, offset + comp);
      const bytes = comp < orig ? inflateSync(raw) : raw;
      out.set(tag, new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    }
    return out;
  }
  if (sig === 0x00010000 || sig === 0x4f54544f || sig === 0x74727565) {
    // ttf, otf: the tables as they are
    const count = v.getUint16(4);
    for (let t = 0; t < count; t++) {
      const e = 12 + t * 16;
      const tag = String.fromCharCode(buf[e]!, buf[e + 1]!, buf[e + 2]!, buf[e + 3]!);
      out.set(tag, new DataView(buf.buffer, buf.byteOffset + v.getUint32(e + 8), v.getUint32(e + 12)));
    }
    return out;
  }
  return null;
}

/** A character's glyph, from a cmap's format 4 or 12 subtable (Unicode, BMP or full). */
function glyphOf(cmap: DataView): ((code: number) => number) | null {
  const count = cmap.getUint16(2);
  let best: { offset: number; format: number } | null = null;
  for (let k = 0; k < count; k++) {
    const platform = cmap.getUint16(4 + k * 8);
    const encoding = cmap.getUint16(6 + k * 8);
    const offset = cmap.getUint32(8 + k * 8);
    const format = cmap.getUint16(offset);
    const unicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
    if (unicode && (format === 4 || format === 12) && (best === null || format === 12)) best = { offset, format };
  }
  if (best === null) return null;
  const o = best.offset;
  if (best.format === 12) {
    const groups = cmap.getUint32(o + 12);
    return (code) => {
      for (let g = 0; g < groups; g++) {
        const at = o + 16 + g * 12;
        const start = cmap.getUint32(at);
        if (code >= start && code <= cmap.getUint32(at + 4)) return cmap.getUint32(at + 8) + code - start;
      }
      return 0;
    };
  }
  const segs = cmap.getUint16(o + 6) / 2;
  const ends = o + 14;
  const starts = ends + segs * 2 + 2;
  const deltas = starts + segs * 2;
  const ranges = deltas + segs * 2;
  return (code) => {
    for (let s = 0; s < segs; s++) {
      if (code > cmap.getUint16(ends + s * 2)) continue;
      const start = cmap.getUint16(starts + s * 2);
      if (code < start) return 0;
      const delta = cmap.getInt16(deltas + s * 2);
      const range = cmap.getUint16(ranges + s * 2);
      if (range === 0) return (code + delta) & 0xffff;
      const g = cmap.getUint16(ranges + s * 2 + range + (code - start) * 2);
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
}

/**
 * The most frequent letter pairs of English text, each a share of the letter
 * pairs (per 100): what a font's kerning changes most. Running text has
 * about 0.65 letter pairs per character (words of 4.7 letters, a space each).
 */
const PAIRS: Record<string, number> = {
  th: 3.56, he: 3.07, in: 2.43, er: 2.05, an: 1.99, re: 1.85, on: 1.76, at: 1.49, en: 1.45, nd: 1.35, ti: 1.34, es: 1.34, or: 1.28,
  te: 1.2, of: 1.17, ed: 1.17, is: 1.13, it: 1.12, al: 1.09, ar: 1.07, st: 1.05, to: 1.04, nt: 1.04, ng: 0.95, se: 0.93, ha: 0.93,
  as: 0.87, ou: 0.87, io: 0.83, le: 0.83, ve: 0.83, co: 0.79, me: 0.79, de: 0.76, hi: 0.76, ri: 0.73, ro: 0.73, ic: 0.7, ne: 0.69,
  ea: 0.69, ra: 0.69, ce: 0.65, li: 0.62, ch: 0.6, ll: 0.58, be: 0.58, ma: 0.57, si: 0.55, om: 0.55, ur: 0.54, ca: 0.54, el: 0.53,
  ta: 0.53, la: 0.52, ns: 0.51, di: 0.5, fo: 0.5, ho: 0.5, pe: 0.49, ec: 0.48, pr: 0.47, no: 0.47, ct: 0.46, us: 0.45, ac: 0.45,
  ot: 0.44, il: 0.43, tr: 0.43, ly: 0.43, nc: 0.42, et: 0.42, ut: 0.42, ss: 0.41, so: 0.41, rs: 0.41, un: 0.41, lo: 0.4, wa: 0.4,
  ge: 0.4, ie: 0.39, wh: 0.39, ee: 0.39, wi: 0.38, em: 0.38, ad: 0.37, ol: 0.37, rt: 0.37, po: 0.36, we: 0.36, na: 0.35, ul: 0.35,
  ni: 0.34, ts: 0.34, mo: 0.34, ow: 0.33, pa: 0.33, im: 0.33, mi: 0.32, ai: 0.32, sh: 0.32, ir: 0.32, su: 0.31, id: 0.31, os: 0.31,
  iv: 0.31, ia: 0.31, am: 0.3, fi: 0.3, ci: 0.3, vi: 0.29, pl: 0.29, ig: 0.29, tu: 0.28, ev: 0.28, ld: 0.28, ry: 0.28, mp: 0.27,
  fe: 0.27, bl: 0.27, ab: 0.27, gh: 0.27, ty: 0.26, op: 0.26, wo: 0.26, sa: 0.26, ay: 0.25, ex: 0.25, ke: 0.25, fr: 0.25, oo: 0.25,
  av: 0.25, ag: 0.25, if: 0.24, ap: 0.24, gr: 0.24, od: 0.24, bo: 0.24, sp: 0.23, rd: 0.23, do: 0.23, uc: 0.23, bu: 0.23, ei: 0.23,
  ov: 0.22, by: 0.22, rm: 0.22, ep: 0.22, tt: 0.22, oc: 0.22, fa: 0.21, ef: 0.21, cu: 0.21, rn: 0.21, sc: 0.2, gi: 0.2, da: 0.2,
  yo: 0.2, cr: 0.2, cl: 0.2, du: 0.2, ga: 0.2, qu: 0.19, ue: 0.19, ff: 0.19, ba: 0.19, ey: 0.19, ls: 0.19, va: 0.19, um: 0.18,
  pp: 0.18, ua: 0.18, up: 0.18, lu: 0.18, go: 0.18, ht: 0.18, ru: 0.17, ug: 0.17, ds: 0.17, lt: 0.17, pi: 0.17, rc: 0.17, rr: 0.17,
  eg: 0.17, au: 0.16, ck: 0.16, ew: 0.16, mu: 0.16, br: 0.16, bi: 0.16, pt: 0.16, ak: 0.16, pu: 0.16, ui: 0.15, rg: 0.15, ib: 0.15,
  tl: 0.15, ny: 0.15, ki: 0.15, rk: 0.15, ys: 0.15, ob: 0.15, mm: 0.15, fu: 0.15, ph: 0.15, og: 0.14, ms: 0.14, ye: 0.14, ud: 0.14,
  mb: 0.14, ip: 0.14, ub: 0.14, oi: 0.14, rl: 0.14, gu: 0.13, dr: 0.13, hr: 0.13, cc: 0.13, tw: 0.13, ft: 0.13, wn: 0.13, nu: 0.12,
};
const PAIRS_PER_CHAR = 0.65;

/**
 * A font's kerning (GPOS pair adjustment, through extension lookups too):
 * the advance it adds between two glyphs, in font units. Null without any.
 */
function kerningOf(gpos: DataView): ((a: number, b: number) => number) | null {
  const u16 = (o: number) => gpos.getUint16(o);
  const lookups: number[] = [];
  const features = u16(6);
  for (let k = 0, n = u16(features); k < n; k++) {
    const rec = features + 2 + k * 6;
    const tag = String.fromCharCode(gpos.getUint8(rec), gpos.getUint8(rec + 1), gpos.getUint8(rec + 2), gpos.getUint8(rec + 3));
    if (tag !== "kern") continue;
    const f = features + u16(rec + 4);
    for (let j = 0, m = u16(f + 2); j < m; j++) if (!lookups.includes(u16(f + 4 + j * 2))) lookups.push(u16(f + 4 + j * 2));
  }
  if (lookups.length === 0) return null;
  const list = u16(8);
  const coverage = (o: number, g: number): number => {
    if (u16(o) === 1) {
      for (let k = 0, n = u16(o + 2); k < n; k++) if (u16(o + 4 + k * 2) === g) return k;
      return -1;
    }
    for (let k = 0, n = u16(o + 2); k < n; k++) {
      const r = o + 4 + k * 6;
      if (g >= u16(r) && g <= u16(r + 2)) return u16(r + 4) + g - u16(r);
    }
    return -1;
  };
  const classOf = (o: number, g: number): number => {
    if (u16(o) === 1) {
      const start = u16(o + 2);
      return g >= start && g < start + u16(o + 4) ? u16(o + 6 + (g - start) * 2) : 0;
    }
    for (let k = 0, n = u16(o + 2); k < n; k++) {
      const r = o + 4 + k * 6;
      if (g >= u16(r) && g <= u16(r + 2)) return u16(r + 4);
    }
    return 0;
  };
  // the subtables of the kern lookups, as pair adjustments (an extension's own one inside)
  const subtables: number[] = [];
  for (const l of lookups) {
    const at = list + u16(list + 2 + l * 2);
    const type = u16(at);
    for (let k = 0, n = u16(at + 4); k < n; k++) {
      let st = at + u16(at + 6 + k * 2);
      if (type === 9) {
        if (u16(st + 2) !== 2) continue;
        st += gpos.getUint32(st + 4);
      } else if (type !== 2) continue;
      subtables.push(st);
    }
  }
  const bits = (f: number) => {
    let n = 0;
    for (let b = f; b; b &= b - 1) n++;
    return n * 2;
  };
  return (a, b) => {
    for (const st of subtables) {
      const index = coverage(st + u16(st + 2), a);
      if (index < 0) continue;
      const f1 = u16(st + 4);
      const f2 = u16(st + 6);
      // (XAdvance: the third field of a value record, after the placements it has)
      if ((f1 & 4) === 0) continue;
      const x = bits(f1 & 3);
      if (u16(st) === 1) {
        const set = st + u16(st + 10 + index * 2);
        const size = 2 + bits(f1) + bits(f2);
        for (let k = 0, n = u16(set); k < n; k++) {
          const r = set + 2 + k * size;
          if (u16(r) === b) return gpos.getInt16(r + 2 + x);
        }
      } else {
        const c2 = classOf(st + u16(st + 10), b);
        const c1 = classOf(st + u16(st + 8), a);
        const size = bits(f1) + bits(f2);
        return gpos.getInt16(st + 16 + (c1 * u16(st + 14) + c2) * size + x);
      }
    }
    return 0;
  };
}

/** A font file's metrics (null: not a font fk reads, or no metrics in it). */
export function fontMetrics(buf: Uint8Array): FontMetrics | null {
  let t: Map<string, DataView> | null;
  try {
    t = tablesOf(buf);
  } catch {
    return null;
  }
  const head = t?.get("head");
  const hhea = t?.get("hhea");
  if (t == null || head === undefined || hhea === undefined) return null;
  const unitsPerEm = head.getUint16(18);
  const os2 = t.get("OS/2");
  // OS/2's typographic metrics when the font says to use them (fsSelection bit 7), else hhea's
  const typo = os2 !== undefined && os2.byteLength >= 74 && (os2.getUint16(62) & 0x80) !== 0;
  const ascent = typo ? os2!.getInt16(68) : hhea.getInt16(4);
  const descent = Math.abs(typo ? os2!.getInt16(70) : hhea.getInt16(6));
  const lineGap = typo ? os2!.getInt16(72) : hhea.getInt16(8);
  let width: number | null = null;
  let mono = (t.get("post")?.getUint32(12) ?? 0) !== 0;
  const cmap = t.get("cmap");
  const hmtx = t.get("hmtx");
  if (cmap !== undefined && hmtx !== undefined) {
    const glyph = glyphOf(cmap);
    const metrics = hhea.getUint16(34);
    if (glyph !== null && metrics > 0) {
      const advance = (c: string) => {
        const g = glyph(c.charCodeAt(0));
        if (g === 0 && c !== " ") return null;
        return hmtx.getUint16(Math.min(g, metrics - 1) * 4);
      };
      width = weighted(advance);
      // its kerning, as text has it: the frequent pairs' average adjustment, per character
      const gpos = t.get("GPOS");
      const kern = gpos === undefined ? null : kerningOf(gpos);
      if (width !== null && kern !== null) {
        let sum = 0;
        let share = 0;
        for (const pair in PAIRS) {
          sum += kern(glyph(pair.charCodeAt(0)), glyph(pair.charCodeAt(1))) * PAIRS[pair]!;
          share += PAIRS[pair]!;
        }
        width += (sum / share) * PAIRS_PER_CHAR;
      }
      if (width !== null && !mono) mono = advance("i") === advance("m") && advance("i") === advance(" ");
    }
  }
  return { unitsPerEm, ascent, descent, lineGap, width, mono };
}

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

/**
 * The fallback face for `family` (named `"<family> fallback"`), from its
 * file's metrics: over Arial, or Courier New for a monospaced font. Without
 * a width (a woff2 whose hmtx is transformed), no size-adjust: its lines'
 * height still fits.
 */
export function fallbackFace(family: string, m: FontMetrics): string {
  const avg = m.width === null ? null : m.width / m.unitsPerEm;
  const size = avg === null ? 1 : avg / (m.mono ? COURIER_AVG : ARIAL_AVG);
  return (
    `@font-face{font-family:${JSON.stringify(family + " fallback")};src:local(${JSON.stringify(m.mono ? "Courier New" : "Arial")});` +
    (avg === null ? "" : `size-adjust:${pct(size)};`) +
    `ascent-override:${pct(m.ascent / m.unitsPerEm / size)};descent-override:${pct(m.descent / m.unitsPerEm / size)};line-gap-override:${pct(m.lineGap / m.unitsPerEm / size)}}`
  );
}

/** A CSS name's own text: `"Geist Mono"`, `'Geist'` or `Geist`, as it is compared. */
const bare = (name: string) => name.trim().replace(/^(["'])(.*)\1$/, "$2").toLowerCase();

/** A font's file kind, from a data: URL's type or a file's extension. */
const KINDS: Record<string, string> = { woff2: "woff2", woff: "woff", ttf: "ttf", otf: "otf", "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf", "font/sfnt": "ttf", "application/font-woff2": "woff2", "application/font-woff": "woff", "application/x-font-ttf": "ttf" };

/**
 * A built stylesheet with its fonts handled (fk build, after every plugin,
 * Tailwind's too, has run): each font a `@font-face` carries (Bun writes
 * them into the CSS as base64; one it wrote as a file beside it, too) is
 * given to `write` as a file named by its family and content, its URL
 * `base` + "/_fk/font/<name>" (kept by the browser for good, fetched once
 * for every page instead of in each page's head); each family's fitted
 * fallback (see fallbackFace) is named after it in the stylesheet's
 * `font-family` lists (`font-family`, `font`, a custom property's). A font on
 * another host is left as it is. `file`: a URL's bytes (a file Bun wrote
 * beside the CSS), or null.
 */
export function fontCss(css: string, base: string, file: (url: string) => Uint8Array | null, write: (name: string, bytes: Uint8Array) => void): string {
  if (!css.includes("@font-face")) return css;
  const families = new Map<string, string>();
  let out = css.replace(/@font-face\s*\{[^}]*\}/g, (face) => {
    const family = /font-family\s*:\s*([^;}]+)/i.exec(face)?.[1]?.trim();
    const slug = (family === undefined ? "font" : bare(family)).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "font";
    let first: Uint8Array | null = null;
    const done = face.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (whole, _q, url: string) => {
      let bytes: Uint8Array | null = null;
      let kind: string | undefined;
      const data = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url);
      if (data !== null) {
        kind = KINDS[data[1]!.toLowerCase()];
        if (kind !== undefined) bytes = data[2] ? new Uint8Array(Buffer.from(data[3]!, "base64")) : new TextEncoder().encode(decodeURIComponent(data[3]!));
      } else if (!/^(?:[a-z]+:|\/\/|#)/i.test(url)) {
        kind = KINDS[/\.(\w+)(?:[?#].*)?$/.exec(url)?.[1]?.toLowerCase() ?? ""];
        if (kind !== undefined) bytes = file(url);
      }
      if (bytes === null || kind === undefined) return whole;
      const name = `${slug}-${Bun.hash(bytes).toString(36).slice(0, 8)}.${kind}`;
      write(name, bytes);
      first ??= bytes;
      return `url("${base}/_fk/font/${name}")`;
    });
    // the family's fallback, from its first face that is not italic (its regular one)
    if (family !== undefined && first !== null && !families.has(bare(family)) && !/font-style\s*:\s*(italic|oblique)/i.test(face)) {
      const m = fontMetrics(first);
      if (m !== null) families.set(bare(family), fallbackFace(family.replace(/^(["'])(.*)\1$/, "$2"), m));
    }
    return done;
  });
  if (families.size === 0) return out;
  // each family's fallback named after it, where the stylesheet lists fonts (not in the @font-face rules themselves)
  out = out.replace(/(@font-face\s*\{[^}]*\})|([{;]\s*)(font-family|font|--[\w-]+)(\s*:\s*)([^;{}]*)/gi, (whole, face, lead, prop, colon, value: string) => {
    if (face !== undefined) return whole;
    const listed = value.split(",");
    let changed = false;
    const next: string[] = [];
    for (let k = 0; k < listed.length; k++) {
      const part = listed[k]!;
      next.push(part);
      // a family is the list's item (in `font`, the shorthand, after the size: its last word)
      const name = prop.toLowerCase() === "font" && k === 0 ? part.trim().split(/\s+(?=["']|[^\s]+$)/).pop()! : part;
      const fallback = families.get(bare(name));
      if (fallback !== undefined && bare(listed[k + 1] ?? "") !== bare(name) + " fallback") {
        next.push(JSON.stringify(name.trim().replace(/^(["'])(.*)\1$/, "$2") + " fallback"));
        changed = true;
      }
    }
    return changed ? `${lead}${prop}${colon}${next.join(",")}` : whole;
  });
  return out + [...families.values()].join("");
}
