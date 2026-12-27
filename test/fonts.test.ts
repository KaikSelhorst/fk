import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { covers, cssImages, fallbackFace, fitFonts, fontMetrics, tablesOf } from "../src/build/fonts";

/** One stylesheet's fonts handled, as fk build does for each (fitFonts). */
const fontCss = (css: string, base: string, file: (url: string) => Uint8Array | null, write: (name: string, bytes: Uint8Array) => void) => fitFonts([css], base, file, write).sheets[0]!;

const geist = new Uint8Array(readFileSync(join(import.meta.dir, "../docs/public/fonts/geist.woff2")));
const mono = new Uint8Array(readFileSync(join(import.meta.dir, "../docs/public/fonts/geist-mono.woff2")));

/** A font file of `kind` from a woff2's tables (the ones the metrics read): sfnt (ttf) or woff. */
function rewrap(woff2: Uint8Array, kind: "ttf" | "woff", change: (tag: string, bytes: Uint8Array) => Uint8Array | null = (_, b) => b): Uint8Array {
  const kept = [...tablesOf(woff2)!].filter(([tag]) => ["head", "hhea", "OS/2", "cmap", "hmtx", "post", "GPOS"].includes(tag));
  const changed = kept.map(([tag, v]) => [tag, change(tag, new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice())] as const);
  const tables = changed.filter(([, b]) => b !== null) as unknown as [string, Uint8Array][];
  const bytes = tables.map(([, b]) => b);
  const pad = (n: number) => (n + 3) & ~3;
  if (kind === "ttf") {
    let at = 12 + tables.length * 16;
    const out = new Uint8Array(at + bytes.reduce((s, b) => s + pad(b.length), 0));
    const v = new DataView(out.buffer);
    v.setUint32(0, 0x00010000);
    v.setUint16(4, tables.length);
    tables.forEach(([tag], k) => {
      for (let c = 0; c < 4; c++) out[12 + k * 16 + c] = tag.charCodeAt(c);
      v.setUint32(12 + k * 16 + 8, at);
      v.setUint32(12 + k * 16 + 12, bytes[k]!.length);
      out.set(bytes[k]!, at);
      at += pad(bytes[k]!.length);
    });
    return out;
  }
  // (zlib'd when that makes it smaller, as the format says: else as it is)
  const packed = bytes.map((b) => {
    const z = deflateSync(b);
    return z.length < b.length ? z : b;
  });
  let at = 44 + tables.length * 20;
  const out = new Uint8Array(at + packed.reduce((s, b) => s + pad(b.length), 0));
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x774f4646);
  v.setUint16(12, tables.length);
  tables.forEach(([tag], k) => {
    const e = 44 + k * 20;
    for (let c = 0; c < 4; c++) out[e + c] = tag.charCodeAt(c);
    v.setUint32(e + 4, at);
    v.setUint32(e + 8, packed[k]!.length);
    v.setUint32(e + 12, bytes[k]!.length);
    out.set(packed[k]!, at);
    at += pad(packed[k]!.length);
  });
  return out;
}

describe("fonts: a fallback fitted from a font file's metrics", () => {
  test("a woff2's metrics: its units, its ascent and descent, its text's width with its kerning; monospaced or not", () => {
    const m = fontMetrics(geist)!;
    expect([m.unitsPerEm, m.ascent, m.descent, m.lineGap, m.mono]).toEqual([1000, 1005, 295, 0, false]);
    // (Edge measures Geist 102.6% as wide as Arial on a paragraph: the kerning brings it from 104.9% to 102.8%);
    // its metric twins too (Linux has Liberation Sans or Arimo, not Arial), then Roboto where none is (Android)
    expect(fallbackFace("Geist", m)).toBe(
      '@font-face{font-family:"Geist fallback";src:local("Arial"),local("Helvetica"),local("Liberation Sans"),local("Arimo");size-adjust:102.84%;ascent-override:97.72%;descent-override:28.68%;line-gap-override:0.00%}' +
        '@font-face{font-family:"Geist fallback android";src:local("Roboto");size-adjust:103.02%;ascent-override:97.55%;descent-override:28.64%;line-gap-override:0.00%}',
    );
    expect(fallbackFace("Geist Mono", fontMetrics(mono)!)).toBe(
      '@font-face{font-family:"Geist Mono fallback";src:local("Courier New"),local("Courier"),local("Liberation Mono"),local("Cousine");size-adjust:100.00%;ascent-override:100.50%;descent-override:29.50%;line-gap-override:0.00%}',
    );
  });

  test("a serif font (its PANOSE): its fallback over Times New Roman and its twins, no Android one", () => {
    // (Geist with a serif's PANOSE: family 2, serif style 2)
    const serif = rewrap(geist, "ttf", (tag, b) => {
      if (tag === "OS/2") (b[32] = 2), (b[33] = 2);
      return b;
    });
    const m = fontMetrics(serif)!;
    expect(m.serif).toBe(true);
    expect(fallbackFace("Serif", m)).toMatch(/^@font-face\{font-family:"Serif fallback";src:local\("Times New Roman"\),local\("Times"\),local\("Liberation Serif"\),local\("Tinos"\);size-adjust:1\d\d\.\d\d%;[^}]*\}$/);
  });

  test("the same metrics from a ttf and a woff of the same tables; nothing from what is no font", () => {
    for (const kind of ["ttf", "woff"] as const) expect(fontMetrics(rewrap(geist, kind))).toEqual(fontMetrics(geist));
    expect(fontMetrics(new TextEncoder().encode("not a font"))).toBeNull();
    expect(fontMetrics(new Uint8Array([0x77, 0x4f, 0x46, 0x32]))).toBeNull();
  });

  test("a damaged font: its kerning past its end, the widths without it; its head cut short, no metrics; never a build's crash", () => {
    const plain = fontMetrics(rewrap(geist, "ttf", (tag, b) => (tag === "GPOS" ? null : b)))!;
    // GPOS's lookup list pointed past the table's end
    const kerning = fontMetrics(rewrap(geist, "ttf", (tag, b) => (tag === "GPOS" ? (new DataView(b.buffer).setUint16(8, 0xfff0), b) : b)));
    expect(kerning).toEqual(plain);
    expect(fontMetrics(rewrap(geist, "ttf", (tag, b) => (tag === "head" ? b.slice(0, 10) : b)))).toBeNull();
    expect(fontMetrics(rewrap(geist, "ttf", (tag, b) => (tag === "hhea" ? b.slice(0, 20) : b)))).toBeNull();
  });

  test("a built stylesheet: its fonts as files named by family and content, its families' fallbacks in its lists; another host's font as it is", () => {
    const written: string[] = [];
    const data = `data:font/woff2;base64,${Buffer.from(geist).toString("base64")}`;
    const out = fontCss(
      `@font-face{font-family:Geist;src:url(${data})format("woff2")}@font-face{font-family:Inter;src:url(https://fonts.example/inter.woff2)}body{font-family:Geist,sans-serif}p{font-family:Inter}`,
      "/repo",
      () => null,
      (name) => written.push(name),
    );
    expect(written).toEqual([expect.stringMatching(/^geist-[a-z0-9]{1,8}\.woff2$/)]);
    expect(out).toContain(`src:url("/repo/_fk/font/${written[0]}")format("woff2")`);
    expect(out).toContain('body{font-family:Geist,"Geist fallback","Geist fallback android",sans-serif}');
    expect(out).toContain("src:url(https://fonts.example/inter.woff2)");
    expect(out).toContain("p{font-family:Inter}");
    // (a stylesheet with no @font-face: as it is)
    expect(fontCss("body{color:red}", "", () => null, () => {})).toBe("body{color:red}");
  });

  test("unicode-range read as the browser does: ranges, single points, wildcards; none is every character", () => {
    const latin = "U+??,U+131,U+152-153,U+2000-206f";
    expect([covers(latin, 0x61), covers(latin, 0x131), covers(latin, 0x2014), covers(latin, 0x0416)]).toEqual([true, true, true, false]);
    // (U+4?? is U+0400-04FF; U+4??? is U+4000-4FFF, CJK)
    expect([covers("U+4??", 0x416), covers("U+4??", 0x4e2d), covers("U+4???", 0x4e2d), covers(" u+0400-04ff ", 0x416)]).toEqual([true, false, true, true]);
    expect(covers(undefined, 0x4e2d)).toBe(true);
  });

  test("a family declared in one stylesheet is fitted in another's lists (a CSS module's); split by unicode-range, from its face with Latin letters", () => {
    // its first face a script's subset with no Latin letters (here: no cmap at all), its second Geist
    const other = rewrap(geist, "ttf", (tag, b) => (tag === "cmap" ? null : b));
    const url = (b: Uint8Array) => `data:font/ttf;base64,${Buffer.from(b).toString("base64")}`;
    const { sheets, fonts } = fitFonts(
      [
        `@font-face{font-family:"My Sans";src:url(${url(other)});unicode-range:U+0400-04FF}@font-face{font-family:"My Sans";src:url(${url(rewrap(geist, "ttf"))});unicode-range:U+0000-00FF}`,
        `.title{font:700 2rem "My Sans",sans-serif}`,
      ],
      "",
      () => null,
      () => {},
    );
    expect(sheets[1]).toBe('.title{font:700 2rem "My Sans","My Sans fallback","My Sans fallback android",sans-serif}');
    // the fallbacks once, beside the family's first @font-face; their width from its Latin face
    expect(sheets[0]!.match(/font-family:"My Sans fallback"/g)?.length).toBe(1);
    expect(sheets[1]).not.toContain("@font-face");
    expect(fonts).toEqual([{ family: "My Sans", file: expect.stringMatching(/^my-sans-/), fallbacks: [{ local: "Arial", size: "102.84%" }, { local: "Roboto", size: "103.02%" }] }]);
  });

  test("a family of several weights: its fallback fitted to the first face, not the last (#358)", () => {
    const face = (b: Uint8Array, weight: number) => `@font-face{font-family:"My Sans";font-weight:${weight};src:url(data:font/ttf;base64,${Buffer.from(rewrap(b, "ttf")).toString("base64")})}`;
    const fitted = (css: string) => fitFonts([css + `.a{font-family:"My Sans",sans-serif}`], "", () => null, () => {}).fonts[0]!.fallbacks;
    const [sans, wide] = [fitted(face(geist, 400)), fitted(face(mono, 400))];
    expect(sans).not.toEqual(wide);
    expect(fitted(face(geist, 400) + face(mono, 700))).toEqual(sans);
    expect(fitted(face(mono, 400) + face(geist, 700))).toEqual(wide);
  });

  test("a built stylesheet's images past 4 kB taken out of it (Bun writes up to 128 kB in, as base64); a small one stays", () => {
    const big = Buffer.alloc(10_000, 3);
    const written: string[] = [];
    const out = cssImages(`.a{background:url(data:image/png;base64,${big.toString("base64")})}.b{background:url("data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}")}`, "/repo", (name, bytes) => {
      written.push(name);
      expect(bytes.length).toBe(10_000);
    });
    expect(written).toEqual([expect.stringMatching(/^image-[a-z0-9]+\.png$/)]);
    expect(out).toBe(`.a{background:url("/repo/_fk/asset/${written[0]}")}.b{background:url("data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}")}`);
  });

  test("a data: URL with a % a browser would not read either: left as it is, not the build's error (#221)", () => {
    const svg = `.a{background:url("data:image/svg+xml,<svg width=100%>${"x".repeat(5000)}</svg>")}`;
    expect(cssImages(svg, "", () => {})).toBe(svg);
    const font = `@font-face{font-family:A;src:url("data:font/woff2,%E0%A4%A")}`;
    expect(fontCss(font, "", () => null, () => {})).toContain("data:font/woff2,%E0%A4%A");
  });
});
