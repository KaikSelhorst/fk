// The outline of characters in a WOFF (version 1) TrueType font, as SVG path data (y up, font units).
import { inflateSync } from "node:zlib";
export function glyphs(buf: Uint8Array, chars: string) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const n = v.getUint16(12);
  const t: Record<string, DataView> = {};
  for (let i = 0; i < n; i++) {
    const e = 44 + i * 20;
    const tag = String.fromCharCode(...buf.slice(e, e + 4));
    const off = v.getUint32(e + 4), comp = v.getUint32(e + 8), orig = v.getUint32(e + 12);
    const raw = buf.slice(off, off + comp);
    const data = comp < orig ? new Uint8Array(inflateSync(raw)) : raw;
    t[tag] = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }
  const head = t.head!, cmap = t.cmap!, loca = t.loca!, glyf = t.glyf!, hmtx = t.hmtx!, hhea = t.hhea!;
  const upm = head.getUint16(18), longLoca = head.getInt16(50) === 1;
  // cmap format 4 (3,1)
  const gid = (cp: number) => {
    const count = cmap.getUint16(2);
    for (let i = 0; i < count; i++) {
      const st = cmap.getUint32(8 + i * 8);
      if (cmap.getUint16(st) !== 4) continue;
      const seg = cmap.getUint16(st + 6) / 2, ends = st + 14, starts = ends + seg * 2 + 2, deltas = starts + seg * 2, ranges = deltas + seg * 2;
      for (let s = 0; s < seg; s++) {
        const end = cmap.getUint16(ends + s * 2), start = cmap.getUint16(starts + s * 2);
        if (cp < start || cp > end) continue;
        const delta = cmap.getInt16(deltas + s * 2), ro = cmap.getUint16(ranges + s * 2);
        if (ro === 0) return (cp + delta) & 0xffff;
        const g = cmap.getUint16(ranges + s * 2 + ro + (cp - start) * 2);
        return g === 0 ? 0 : (g + delta) & 0xffff;
      }
    }
    return 0;
  };
  const at = (g: number) => (longLoca ? loca.getUint32(g * 4) : loca.getUint16(g * 2) * 2);
  const advance = (g: number) => hmtx.getUint16(Math.min(g, hhea.getUint16(34) - 1) * 4);
  /** A simple glyph's contours: points with on-curve flags. */
  const contours = (g: number): { x: number; y: number; on: boolean }[][] => {
    const o = at(g);
    if (at(g + 1) === o) return [];
    const nc = glyf.getInt16(o);
    if (nc < 0) throw new Error("composite glyph " + g);
    const endPts: number[] = [];
    for (let i = 0; i < nc; i++) endPts.push(glyf.getUint16(o + 10 + i * 2));
    const np = endPts.at(-1)! + 1;
    let p = o + 10 + nc * 2;
    p += 2 + glyf.getUint16(p);
    const flags: number[] = [];
    while (flags.length < np) {
      const f = glyf.getUint8(p++);
      flags.push(f);
      if (f & 8) { let r = glyf.getUint8(p++); while (r--) flags.push(f); }
    }
    const xs: number[] = [], ys: number[] = [];
    let x = 0;
    for (const f of flags) { if (f & 2) { const d = glyf.getUint8(p++); x += f & 16 ? d : -d; } else if (!(f & 16)) { x += glyf.getInt16(p); p += 2; } xs.push(x); }
    let y = 0;
    for (const f of flags) { if (f & 4) { const d = glyf.getUint8(p++); y += f & 32 ? d : -d; } else if (!(f & 32)) { y += glyf.getInt16(p); p += 2; } ys.push(y); }
    const out: { x: number; y: number; on: boolean }[][] = [];
    let s = 0;
    for (const e of endPts) { out.push(xs.slice(s, e + 1).map((xx, i) => ({ x: xx, y: ys[s + i]!, on: !!(flags[s + i]! & 1) }))); s = e + 1; }
    return out;
  };
  return {
    upm,
    ascender: hhea.getInt16(4),
    descender: hhea.getInt16(6),
    chars: [...chars].map((ch) => {
      const g = gid(ch.codePointAt(0)!);
      return { ch, gid: g, advance: advance(g), contours: contours(g) };
    }),
  };
}
/** Contours as SVG path data, y flipped (font y up, SVG y down), shifted by dx. */
export function path(cs: { x: number; y: number; on: boolean }[][], dx = 0, tf = (x: number, y: number): [number, number] => [x, y]) {
  const P = (pt: { x: number; y: number }) => { const [x, y] = tf(pt.x + dx, pt.y); return `${+x.toFixed(1)} ${+(-y).toFixed(1)}`; };
  let d = "";
  for (const c of cs) {
    if (c.length === 0) continue;
    // start at an on-curve point (or the midpoint of the first two off ones)
    let start = c.findIndex((q) => q.on);
    const pts = start === -1 ? c : [...c.slice(start), ...c.slice(0, start)];
    const first = start === -1 ? { x: (c[0]!.x + c[1]!.x) / 2, y: (c[0]!.y + c[1]!.y) / 2, on: true } : pts[0]!;
    d += `M${P(first)}`;
    const seq = start === -1 ? [...pts, first] : [...pts.slice(1), pts[0]!];
    for (let i = 0; i < seq.length; i++) {
      const q = seq[i]!;
      if (q.on) d += `L${P(q)}`;
      else {
        const nx = seq[i + 1] ?? first;
        const end = nx.on ? nx : { x: (q.x + nx.x) / 2, y: (q.y + nx.y) / 2, on: true };
        d += `Q${P(q)} ${P(end)}`;
        if (nx.on) i++;
      }
    }
    d += "Z";
  }
  return d;
}
/* a look at a font's f and k: bun docs/logo/glyphs.ts <file.woff> */
if (import.meta.main) {
  const f = glyphs(new Uint8Array(await Bun.file(process.argv[2]!).arrayBuffer()), "fk");
  console.log("upm", f.upm, "ascender", f.ascender, "descender", f.descender);
  for (const c of f.chars) console.log(c.ch, "gid", c.gid, "advance", c.advance, "contours", c.contours.length, "points", c.contours.reduce((a, x) => a + x.length, 0), "x", Math.min(...c.contours.flat().map((p) => p.x)), "..", Math.max(...c.contours.flat().map((p) => p.x)), "y", Math.min(...c.contours.flat().map((p) => p.y)), "..", Math.max(...c.contours.flat().map((p) => p.y)));
}
