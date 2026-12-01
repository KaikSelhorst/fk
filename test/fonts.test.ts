import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { fallbackFace, fontCss, fontMetrics, tablesOf } from "../src/fonts";

const geist = new Uint8Array(readFileSync(join(import.meta.dir, "../docs/public/fonts/geist.woff2")));
const mono = new Uint8Array(readFileSync(join(import.meta.dir, "../docs/public/fonts/geist-mono.woff2")));

/** A font file of `kind` from a woff2's tables (the ones the metrics read): sfnt (ttf) or woff. */
function rewrap(woff2: Uint8Array, kind: "ttf" | "woff"): Uint8Array {
  const tables = [...tablesOf(woff2)!].filter(([tag]) => ["head", "hhea", "OS/2", "cmap", "hmtx", "post", "GPOS"].includes(tag));
  const bytes = tables.map(([, v]) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice());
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
    // (Edge measures Geist 102.6% as wide as Arial on a paragraph: the kerning brings it from 104.9% to 102.8%)
    expect(fallbackFace("Geist", m)).toContain("size-adjust:102.84%");
    expect(fallbackFace("Geist Mono", fontMetrics(mono)!)).toBe(
      '@font-face{font-family:"Geist Mono fallback";src:local("Courier New");size-adjust:99.98%;ascent-override:100.52%;descent-override:29.50%;line-gap-override:0.00%}',
    );
  });

  test("the same metrics from a ttf and a woff of the same tables; nothing from what is no font", () => {
    for (const kind of ["ttf", "woff"] as const) expect(fontMetrics(rewrap(geist, kind))).toEqual(fontMetrics(geist));
    expect(fontMetrics(new TextEncoder().encode("not a font"))).toBeNull();
    expect(fontMetrics(new Uint8Array([0x77, 0x4f, 0x46, 0x32]))).toBeNull();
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
    expect(out).toContain('body{font-family:Geist,"Geist fallback",sans-serif}');
    expect(out).toContain("src:url(https://fonts.example/inter.woff2)");
    expect(out).toContain("p{font-family:Inter}");
    // (a stylesheet with no @font-face: as it is)
    expect(fontCss("body{color:red}", "", () => null, () => {})).toBe("body{color:red}");
  });
});
