// The browsers the tests drive, at the versions in browsers.json: downloaded once from their makers
// (Mozilla's archive, Google's Chrome for Testing), checked against the SHA-256 written there, and kept
// in ~/.cache/fk-browsers/. Nothing to install by hand, the same build for everyone; no package.
//
//   bun browsers.ts          # downloads what is missing, says where each one is
//   bun browsers.ts --pin    # moves browsers.json to today's stable versions (a commit of its own)
//
// CHROME=/path or FIREFOX=/path: that browser instead.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";

type Name = "firefox" | "chrome";
type Pin = { version: string; url: string; sha256: string; bin: string };

const PINS = join(import.meta.dir, "browsers.json");
const CACHE = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "fk-browsers");

const pins = async (): Promise<Record<Name, Pin>> => Bun.file(PINS).json();

/** A pinned browser's executable, downloaded and checked the first time. */
export async function browser(name: Name): Promise<string> {
  const own = name === "firefox" ? process.env.FIREFOX : process.env.CHROME;
  if (own) return own;
  if (process.platform !== "linux" || process.arch !== "x64")
    throw new Error(`the pinned ${name} is a Linux x64 build; on ${process.platform} ${process.arch} set ${name === "firefox" ? "FIREFOX" : "CHROME"}=/path/to/${name}`);
  const pin = (await pins())[name];
  const dir = join(CACHE, `${name}-${pin.version}`);
  const bin = join(dir, pin.bin);
  if (!existsSync(join(dir, ".ok"))) await install(name, pin, dir);
  return bin;
}

async function install(name: Name, pin: Pin, dir: string) {
  const file = `${dir}.download`;
  // one left by --pin, checked as any download
  let sha256: string;
  if (existsSync(file)) sha256 = new Bun.CryptoHasher("sha256").update(await Bun.file(file).arrayBuffer()).digest("hex");
  else {
    console.error(`fk: downloading ${name} ${pin.version} (once, into ${CACHE})`);
    ({ sha256 } = await download(pin.url, file));
  }
  if (sha256 !== pin.sha256) {
    rmSync(file, { force: true });
    throw new Error(`${name} ${pin.version}: the download's SHA-256 is ${sha256}, browsers.json expects ${pin.sha256}; nothing was extracted (${pin.url})`);
  }
  const tmp = `${dir}.partial`;
  rmSync(tmp, { recursive: true, force: true });
  mkdirSync(tmp, { recursive: true });
  if (pin.url.endsWith(".zip")) unzip(new Uint8Array(await Bun.file(file).arrayBuffer()), tmp);
  else {
    const tar = Bun.spawnSync(["tar", "-xf", file, "-C", tmp]);
    if (tar.exitCode !== 0) throw new Error(`${name}: tar could not extract ${file}: ${tar.stderr.toString()}`);
  }
  rmSync(file, { force: true });
  missingLibraries(name, join(tmp, pin.bin));
  rmSync(dir, { recursive: true, force: true });
  renameSync(tmp, dir);
  writeFileSync(join(dir, ".ok"), `${pin.sha256}\n`);
}

/** Streams a URL into a file, hashing it on the way: its SHA-256 and MD5 (hex, base64). */
async function download(url: string, file: string) {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`could not download ${url}: HTTP ${res.status}`);
  mkdirSync(dirname(file), { recursive: true });
  const sha = createHash("sha256");
  const md5 = createHash("md5");
  const out = Bun.file(file).writer();
  const total = Number(res.headers.get("content-length")) || 0;
  let got = 0;
  let shown = 0;
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    sha.update(chunk);
    md5.update(chunk);
    out.write(chunk);
    got += chunk.length;
    if (total && process.stderr.isTTY && got - shown > total / 50) (shown = got), process.stderr.write(`\r  ${Math.round((got / total) * 100)}% of ${Math.round(total / 1e6)} MB`);
  }
  await out.end();
  if (process.stderr.isTTY && total) process.stderr.write("\n");
  return { sha256: sha.digest("hex"), md5: md5.digest("base64"), header: res.headers.get("x-goog-hash") };
}

/** A zip's files into `dir`, their Unix modes and symbolic links kept (no zip64: Chrome's are smaller). */
function unzip(buf: Uint8Array, dir: string) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let end = buf.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip file");
  const root = resolve(dir) + sep;
  const text = new TextDecoder();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("a zip's directory entry is broken");
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLength = v.getUint16(p + 28, true);
    const mode = v.getUint32(p + 38, true) >>> 16;
    const at = v.getUint32(p + 42, true);
    const name = text.decode(buf.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    const path = resolve(dir, name);
    if (!path.startsWith(root)) throw new Error(`a zip entry outside its folder: ${name}`);
    if (name.endsWith("/")) {
      mkdirSync(path, { recursive: true });
      continue;
    }
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true);
    const data = buf.subarray(start, start + size);
    const body = method === 0 ? data : method === 8 ? inflateRawSync(data) : null;
    if (!body) throw new Error(`a zip entry compressed with method ${method}: ${name}`);
    mkdirSync(dirname(path), { recursive: true });
    if ((mode & 0o170000) === 0o120000) symlinkSync(text.decode(body), path);
    else writeFileSync(path, body), chmodSync(path, mode & 0o777 || 0o644);
  }
}

// the system libraries a browser needs that this machine lacks, and the Debian/Ubuntu package of each
const PACKAGES: Record<string, string> = {
  "libgtk-3.so.0": "libgtk-3-0", "libasound.so.2": "libasound2", "libnss3.so": "libnss3", "libnspr4.so": "libnspr4",
  "libgbm.so.1": "libgbm1", "libxkbcommon.so.0": "libxkbcommon0", "libatk-1.0.so.0": "libatk1.0-0",
  "libatk-bridge-2.0.so.0": "libatk-bridge2.0-0", "libatspi.so.0": "libatspi2.0-0", "libcups.so.2": "libcups2",
  "libdrm.so.2": "libdrm2", "libXcomposite.so.1": "libxcomposite1", "libXdamage.so.1": "libxdamage1",
  "libXrandr.so.2": "libxrandr2", "libXfixes.so.3": "libxfixes3", "libpango-1.0.so.0": "libpango-1.0-0",
  "libcairo.so.2": "libcairo2", "libX11-xcb.so.1": "libx11-xcb1", "libdbus-1.so.3": "libdbus-1-3",
};
function missingLibraries(name: Name, bin: string) {
  // Firefox's code is in libxul.so, which its executable loads later
  const xul = join(dirname(bin), "libxul.so");
  const missing = new Set<string>();
  for (const f of [bin, ...(existsSync(xul) ? [xul] : [])])
    for (const m of Bun.spawnSync(["ldd", f], { env: { ...process.env, LD_LIBRARY_PATH: dirname(bin) } }).stdout.toString().matchAll(/^\s*(\S+) => not found/gm)) missing.add(m[1]!);
  if (!missing.size) return;
  const apt = [...new Set([...missing].map((l) => PACKAGES[l]).filter(Boolean))];
  throw new Error(`${name} needs system libraries this machine does not have: ${[...missing].join(", ")}` +
    (apt.length ? `\n  on Debian or Ubuntu (WSL too): sudo apt install ${apt.join(" ")}` : "") + `\n  then run this again`);
}

/** browsers.json moved to today's stable versions, each hash checked against its maker's own. */
async function pin() {
  const ff = (await (await fetch("https://product-details.mozilla.org/1.0/firefox_versions.json")).json()).LATEST_FIREFOX_VERSION as string;
  const ffPath = `linux-x86_64/en-US/firefox-${ff}.tar.xz`;
  const sums = await (await fetch(`https://archive.mozilla.org/pub/firefox/releases/${ff}/SHA256SUMS`)).text();
  const ffSha = sums.split("\n").find((l) => l.endsWith(`  ${ffPath}`))?.split(" ")[0];
  if (!ffSha) throw new Error(`Mozilla's SHA256SUMS for ${ff} has no ${ffPath}`);
  const cft = (await (await fetch("https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json")).json()).channels.Stable;
  const chromeUrl = cft.downloads.chrome.find((d: any) => d.platform === "linux64").url as string;
  // Chrome for Testing publishes no SHA-256: downloaded, its MD5 checked against Google's storage
  // (x-goog-hash), and its SHA-256 written here, so every later download is checked against it
  // (kept for the install below)
  const file = join(CACHE, `chrome-${cft.version}.download`);
  const got = await download(chromeUrl, file);
  if (!got.header?.includes(`md5=${got.md5}`)) throw rmSync(file, { force: true }), new Error(`Chrome ${cft.version}: its MD5 ${got.md5} is not Google's (${got.header})`);
  const next: Record<Name, Pin> = {
    firefox: { version: ff, url: `https://archive.mozilla.org/pub/firefox/releases/${ff}/${ffPath}`, sha256: ffSha, bin: "firefox/firefox" },
    chrome: { version: cft.version, url: chromeUrl, sha256: got.sha256, bin: "chrome-linux64/chrome" },
  };
  await Bun.write(PINS, JSON.stringify(next, null, 2) + "\n");
  console.log(`browsers.json: Firefox ${ff}, Chrome ${cft.version}`);
}

if (import.meta.main) {
  if (process.argv.includes("--pin")) await pin();
  for (const name of ["firefox", "chrome"] as const) console.log(`${name}: ${await browser(name)}`);
}
