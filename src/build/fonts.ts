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
  /** serifed, by its PANOSE (a Latin text face whose serif style is not sans) */
  serif: boolean;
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
/** Arial's advances for those characters, per 1000 units (read from Windows' arial.ttf: Helvetica's metrics, which Arial keeps). */
const ARIAL: Record<string, number> = {
  " ": 278, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556,
  p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667,
  Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  ",": 278, ".": 278, "-": 333, "'": 191, '"': 355, "(": 333, ")": 333, ":": 278,
  "0": 556, "1": 556, "2": 556, "3": 556, "4": 556, "5": 556, "6": 556, "7": 556, "8": 556, "9": 556,
};
/** Times New Roman's (read from Windows' times.ttf). */
const TIMES: Record<string, number> = {
  " ": 250, a: 444, b: 500, c: 444, d: 500, e: 444, f: 333, g: 500, h: 500, i: 278, j: 278, k: 500, l: 278, m: 778, n: 500, o: 500,
  p: 500, q: 500, r: 333, s: 389, t: 278, u: 500, v: 500, w: 722, x: 500, y: 500, z: 444,
  A: 722, B: 667, C: 667, D: 722, E: 611, F: 556, G: 722, H: 722, I: 333, J: 389, K: 722, L: 611, M: 889, N: 722, O: 722, P: 556,
  Q: 722, R: 667, S: 556, T: 611, U: 722, V: 722, W: 944, X: 722, Y: 722, Z: 611,
  ",": 250, ".": 250, "-": 333, "'": 180, '"': 408, "(": 333, ")": 333, ":": 278,
  "0": 500, "1": 500, "2": 500, "3": 500, "4": 500, "5": 500, "6": 500, "7": 500, "8": 500, "9": 500,
};
/** Roboto's (Google Fonts' Roboto 3, its 400): Android's system font, where Arial is not. */
const ROBOTO: Record<string, number> = {
  " ": 248, a: 544, b: 562, c: 523, d: 564, e: 530, f: 348, g: 562, h: 551, i: 243, j: 239, k: 507, l: 243, m: 877, n: 552, o: 570,
  p: 562, q: 568, r: 339, s: 516, t: 327, u: 551, v: 484, w: 751, x: 496, y: 473, z: 496,
  A: 652, B: 623, C: 651, D: 656, E: 568, F: 553, G: 681, H: 713, I: 272, J: 552, K: 627, L: 539, M: 873, N: 713, O: 688, P: 631,
  Q: 688, R: 616, S: 594, T: 597, U: 648, V: 637, W: 887, X: 627, Y: 601, Z: 599,
  ",": 197, ".": 264, "-": 276, "'": 175, '"': 320, "(": 342, ")": 348, ":": 242,
  "0": 562, "1": 562, "2": 562, "3": 562, "4": 562, "5": 562, "6": 562, "7": 562, "8": 562, "9": 562,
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

/**
 * What a fallback is drawn with: system fonts of the same widths (each the
 * metric twin of the first: a Linux has Liberation or the Chrome OS fonts,
 * not Arial), their average width over English text.
 */
const REFERENCES = {
  sans: { local: ["Arial", "Helvetica", "Liberation Sans", "Arimo"], avg: weighted((c) => ARIAL[c]!)! / 1000 },
  serif: { local: ["Times New Roman", "Times", "Liberation Serif", "Tinos"], avg: weighted((c) => TIMES[c]!)! / 1000 },
  mono: { local: ["Courier New", "Courier", "Liberation Mono", "Cousine"], avg: 0.6 },
  // (where none of the sans ones is: Android)
  android: { local: ["Roboto"], avg: weighted((c) => ROBOTO[c]!)! / 1000 },
};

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

/**
 * A font file's metrics (null: not a font fk reads, or no metrics in it).
 * A table that points past its end (a damaged file) is no metrics; damaged
 * kerning is no kerning, the widths kept.
 */
export function fontMetrics(buf: Uint8Array): FontMetrics | null {
  try {
    return metricsOf(tablesOf(buf));
  } catch {
    return null;
  }
}

function metricsOf(t: Map<string, DataView> | null): FontMetrics | null {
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
      if (width !== null && gpos !== undefined) {
        try {
          const kern = kerningOf(gpos);
          if (kern !== null) {
            let sum = 0;
            let share = 0;
            for (const pair in PAIRS) {
              sum += kern(glyph(pair.charCodeAt(0)), glyph(pair.charCodeAt(1))) * PAIRS[pair]!;
              share += PAIRS[pair]!;
            }
            width += (sum / share) * PAIRS_PER_CHAR;
          }
        } catch {
          // (its offsets past its end: no kerning)
        }
      }
      if (width !== null && !mono) mono = advance("i") === advance("m") && advance("i") === advance(" ");
    }
  }
  // PANOSE (OS/2 bytes 32..): a Latin text face (family 2) whose serif style is a serif (2-10; 11-13 are sans)
  const serif = os2 !== undefined && os2.byteLength >= 34 && os2.getUint8(32) === 2 && os2.getUint8(33) >= 2 && os2.getUint8(33) <= 10;
  return { unitsPerEm, ascent, descent, lineGap, width, mono, serif };
}

const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

/** The fallback families a font gets, in the order its lists name them: over the desktops' fonts, then over Android's for a sans. */
const fallbacksOf = (family: string, m: FontMetrics) =>
  m.mono ? [[family + " fallback", REFERENCES.mono]] as const
  : m.serif ? [[family + " fallback", REFERENCES.serif]] as const
  : ([[family + " fallback", REFERENCES.sans], [family + " fallback android", REFERENCES.android]] as const);

/**
 * The fallback faces for `family`, from its file's metrics: each over a
 * system font of the font's kind (sans, serif, monospaced) and its metric
 * twins, with the font's width (`size-adjust`), ascent, descent and line
 * gap; a sans font's second over Roboto, used where none of the first is
 * (Android). Without a width (a woff2 whose hmtx is transformed), no
 * size-adjust: the lines' height still fits.
 */
export function fallbackFace(family: string, m: FontMetrics): string {
  const avg = m.width === null ? null : m.width / m.unitsPerEm;
  let out = "";
  for (const [name, ref] of fallbacksOf(family, m)) {
    const size = avg === null ? 1 : avg / ref.avg;
    out +=
      `@font-face{font-family:${JSON.stringify(name)};src:${ref.local.map((l) => `local(${JSON.stringify(l)})`).join(",")};` +
      (avg === null ? "" : `size-adjust:${pct(size)};`) +
      `ascent-override:${pct(m.ascent / m.unitsPerEm / size)};descent-override:${pct(m.descent / m.unitsPerEm / size)};line-gap-override:${pct(m.lineGap / m.unitsPerEm / size)}}`;
  }
  return out;
}

/** The fallback families' names for `family`, as its lists name them after it. */
const fallbackNames = (family: string, m: FontMetrics): string[] => fallbacksOf(family, m).map(([n]) => n);

/**
 * Whether a face's `unicode-range` (its declaration's value; none: every
 * character) holds `code`: ranges (`U+0000-00FF`), single points, and
 * wildcards (`U+4??`).
 */
export function covers(range: string | undefined, code: number): boolean {
  if (range === undefined) return true;
  for (const part of range.split(",")) {
    const m = /^\s*u\+([0-9a-f?]+)(?:-([0-9a-f]+))?\s*$/i.exec(part);
    if (m === null) continue;
    const lo = parseInt(m[1]!.replace(/\?/g, "0"), 16);
    const hi = m[2] !== undefined ? parseInt(m[2], 16) : parseInt(m[1]!.replace(/\?/g, "f"), 16);
    if (code >= lo && code <= hi) return true;
  }
  return false;
}

/** A face's `unicode-range`, if it has one. */
export const rangeOf = (face: string) => /unicode-range\s*:\s*([^;}]+)/i.exec(face)?.[1];

/** A CSS name's own text: `"Geist Mono"`, `'Geist'` or `Geist`, as it is compared. */
const bare = (name: string) => name.trim().replace(/^(["'])(.*)\1$/, "$2").toLowerCase();

/** A font's file kind, from a data: URL's type or a file's extension. */
const KINDS: Record<string, string> = { woff2: "woff2", woff: "woff", ttf: "ttf", otf: "otf", "font/woff2": "woff2", "font/woff": "woff", "font/ttf": "ttf", "font/otf": "otf", "font/sfnt": "ttf", "application/font-woff2": "woff2", "application/font-woff": "woff", "application/x-font-ttf": "ttf" };

/** What fitFonts did with a family: its file, and each fallback's size-adjust against its system font. */
export interface FittedFont {
  family: string;
  file: string;
  fallbacks: { local: string; size: string | null }[];
}

/**
 * Built stylesheets with their fonts handled (fk build, after every plugin,
 * Tailwind's too, has run). Each font a `@font-face` carries (Bun writes
 * them into the CSS as base64; one it wrote as a file beside it, too) is
 * given to `write` as a file named by its family and content, its URL
 * `base` + "/_fk/font/<name>" (kept by the browser for good, fetched once
 * for every page instead of in each page's head). Each family's fitted
 * fallbacks (see fallbackFace), from its first face that is not italic and
 * covers Latin letters (a family split by unicode-range has one per script),
 * are written beside its first @font-face and named after it in every
 * stylesheet's `font-family` lists (`font-family`, `font`, a custom
 * property's): a family declared in one file is listed fitted in another (a
 * CSS module's). A font on another host is left as it is. `file`: a URL's
 * bytes (a file Bun wrote beside the CSS), or null.
 */
export function fitFonts(
  sheets: string[],
  base: string,
  file: (url: string, sheet: number) => Uint8Array | null,
  write: (name: string, bytes: Uint8Array) => void,
): { sheets: string[]; fonts: FittedFont[] } {
  // each family: its names after it, its fallback faces, the file its fallback came from
  const families = new Map<string, { names: string[]; faces: string; file: string; metrics: FontMetrics }>();
  // (`latin`: how many of its candidates, the first ones, have Latin letters)
  const pending = new Map<string, { sheet: number; latin: number; candidates: { bytes: Uint8Array; name: string }[] }>();
  const out = sheets.map((css, i) => {
    if (!css.includes("@font-face")) return css;
    return css.replace(/@font-face\s*\{[^}]*\}/g, (face) => {
      const family = /font-family\s*:\s*([^;}]+)/i.exec(face)?.[1]?.trim();
      const slug = (family === undefined ? "font" : bare(family)).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "font";
      let first: { bytes: Uint8Array; name: string } | null = null;
      const done = face.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (whole, _q, url: string) => {
        let bytes: Uint8Array | null = null;
        let kind: string | undefined;
        const data = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(url);
        if (data !== null) {
          kind = KINDS[data[1]!.toLowerCase()];
          if (kind !== undefined) bytes = data[2] ? new Uint8Array(Buffer.from(data[3]!, "base64")) : percentDecoded(data[3]!);
        } else if (!/^(?:[a-z]+:|\/\/|#)/i.test(url)) {
          kind = KINDS[/\.(\w+)(?:[?#].*)?$/.exec(url)?.[1]?.toLowerCase() ?? ""];
          if (kind !== undefined) bytes = file(url, i);
        }
        if (bytes === null || kind === undefined) return whole;
        const name = `${slug}-${Bun.hash(bytes).toString(36).slice(0, 8)}.${kind}`;
        write(name, bytes);
        first ??= { bytes, name };
        return `url("${base}/_fk/font/${name}")`;
      });
      if (family !== undefined && first !== null && !/font-style\s*:\s*(italic|oblique)/i.test(face)) {
        const key = bare(family);
        const p = pending.get(key) ?? { sheet: i, latin: 0, candidates: [] };
        // (the faces for Latin text first, in their order: a family split by unicode-range has one per script)
        if (covers(rangeOf(face), 0x61)) p.candidates.splice(p.latin++, 0, first);
        else p.candidates.push(first);
        pending.set(key, p);
      }
      return done;
    });
  });
  // each family's fallback, from its first face with Latin letters (else its first with metrics)
  for (const [key, p] of pending) {
    let chosen: { metrics: FontMetrics; name: string } | null = null;
    for (const c of p.candidates) {
      const m = fontMetrics(c.bytes);
      if (m === null) continue;
      if (chosen === null || (chosen.metrics.width === null && m.width !== null)) chosen = { metrics: m, name: c.name };
      if (m.width !== null) break;
    }
    if (chosen === null) continue;
    const display = sheets[p.sheet]!.match(new RegExp(`font-family\\s*:\\s*(["']?)(${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})\\1`, "i"))?.[2] ?? key;
    families.set(key, { names: fallbackNames(display, chosen.metrics), faces: fallbackFace(display, chosen.metrics), file: chosen.name, metrics: chosen.metrics });
  }
  if (families.size === 0) return { sheets: out, fonts: [] };
  const done = out.map((css) => {
    // the families this sheet declares: their fallback faces go in it, in each that does (fk build's entry sheet holds every
    // rule, a route's its own: the faces wherever the family is, never only in a sheet no page has)
    const needs = new Set<string>();
    for (const m of css.matchAll(/@font-face\s*\{[^}]*font-family\s*:\s*([^;}]+)/gi)) if (families.has(bare(m[1]!))) needs.add(bare(m[1]!));
    // the fallbacks named after their family, where a stylesheet lists fonts (not in the @font-face rules themselves)
    let next = css.replace(/(@font-face\s*\{[^}]*\})|([{;]\s*)(font-family|font|--[\w-]+)(\s*:\s*)([^;{}]*)/gi, (whole, face, lead, prop, colon, value: string) => {
      if (face !== undefined) return whole;
      const listed = value.split(",");
      let changed = false;
      const items: string[] = [];
      for (let k = 0; k < listed.length; k++) {
        const part = listed[k]!;
        items.push(part);
        // a family is the list's item (in `font`, the shorthand, after the size: its last word)
        const name = prop.toLowerCase() === "font" && k === 0 ? (/(["'][^"']*["']|[^\s"']+)\s*$/.exec(part)?.[1] ?? part) : part;
        const f = families.get(bare(name));
        if (f !== undefined && bare(listed[k + 1] ?? "") !== bare(f.names[0]!)) {
          for (const n of f.names) items.push(JSON.stringify(n));
          changed = true;
        }
      }
      return changed ? `${lead}${prop}${colon}${items.join(",")}` : whole;
    });
    for (const key of needs) next += families.get(key)!.faces;
    return next;
  });
  const fonts = [...families.entries()].map(([, f]) => {
    const avg = f.metrics.width === null ? null : f.metrics.width / f.metrics.unitsPerEm;
    return {
      family: f.names[0]!.replace(/ fallback$/, ""),
      file: f.file,
      fallbacks: fallbacksOf(f.names[0]!.replace(/ fallback$/, ""), f.metrics).map(([, ref]) => ({ local: ref.local[0]!, size: avg === null ? null : pct(avg / ref.avg) })),
    };
  });
  return { sheets: done, fonts };
}

/** An image's file kind, by its data: URL's type. */
const IMAGES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif", "image/gif": "gif", "image/svg+xml": "svg" };

/** A data: URL's text, its %XX decoded; null for one with a bad % (the CSS left as it is, not the build's error). */
function percentDecoded(data: string): Uint8Array | null {
  try {
    return new TextEncoder().encode(decodeURIComponent(data));
  } catch {
    return null;
  }
}

/**
 * A built stylesheet's images that Bun wrote into it as base64 (any file up
 * to 128 kB: a background, an icon) taken out into files of their own when
 * larger than `limit` bytes (4 kB, Vite's default): named by their content,
 * their URL `base` + "/_fk/asset/<name>" (kept by the browser for good, not
 * in a stylesheet that holds the first paint back, a third larger as
 * base64). A small one stays, saving a request.
 */
export function cssImages(css: string, base: string, write: (name: string, bytes: Uint8Array) => void, limit = 4096): string {
  if (!css.includes("data:image/")) return css;
  return css.replace(/url\(\s*(["']?)data:(image\/[\w+.-]+)(;base64)?,([^"')]*)\1\s*\)/gi, (whole, _q, type: string, b64: string | undefined, data: string) => {
    const kind = IMAGES[type.toLowerCase()];
    if (kind === undefined) return whole;
    const bytes = b64 ? new Uint8Array(Buffer.from(data, "base64")) : percentDecoded(data);
    // (one a browser would not read either, a % not followed by two hex digits: left as it is)
    if (bytes === null || bytes.length <= limit) return whole;
    const name = `image-${Bun.hash(bytes).toString(36).slice(0, 8)}.${kind}`;
    write(name, bytes);
    return `url("${base}/_fk/asset/${name}")`;
  });
}
