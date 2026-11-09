// A/B of the working tree against a git ref, in one session.
//
//   bun ab.ts <ref> [--bench table|async|dashboard|control] [--rounds 6] [--runs 10] [--throttle 4] [--noise 5]
//   bun ab.ts v0.18.0 --framework fk-store   # another app of the table (default: fk)
//   bun ab.ts HEAD --aa             # A/A: the same code in both places (measures the noise)
//   bun ab.ts HEAD --bench dashboard -- --ticks 20   # arguments after `--` go to the benchmark
//
// The ref is checked out in a temporary worktree. Each round runs both
// versions, alternating which goes first (the second run of a round is
// measured slower on short operations: OPTIMIZATIONS.md § 14.8). Each run
// gives the median of `--runs` samples per metric; the report compares the
// medians over rounds and, per round, new ÷ base (both measured minutes
// apart, so machine drift cancels out).
//
// Verdict per metric: "same" if the median per-round ratio is within
// ±`--noise`% (an A/A of the table benchmark came out −4% to +6% apart, and
// the short operations far more: § 14.8); otherwise "faster"/"slower" only if
// all but at most one round agree (at least 5 rounds), else "unclear" (run
// more rounds). Below the noise, a change every round agrees on (at least 6
// rounds, over 1%) is reported too: with identical code that happens ~3% of
// the time. Watch the number of metrics: one of many can still fluke.
import { $ } from "bun";
import { existsSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const all = Bun.argv.slice(2);
const sep = all.indexOf("--");
const args = sep === -1 ? all : all.slice(0, sep);
const PASS = sep === -1 ? [] : all.slice(sep + 1);
const opt = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1]! : d);
const REF = args[0];
if (!REF || REF.startsWith("--")) throw new Error("usage: bun ab.ts <git ref> [--bench table|async|dashboard|control] [--rounds 6] [--runs 10] [--throttle 4]");
const BENCH = opt("bench", "table");
const ROUNDS = Number(opt("rounds", "6"));
const RUNS = opt("runs", BENCH === "dashboard" ? "5" : "10");
const THROTTLE = opt("throttle", "4");
const NOISE = Number(opt("noise", "5")) / 100;
const AA = args.includes("--aa");
const FW = opt("framework", "fk");

const HERE = import.meta.dir;
const REPO = (await $`git rev-parse --show-toplevel`.cwd(HERE).text()).trim();

// ------------------------------------------------------------------ the base
const base = join(tmpdir(), `fk-ab-${process.pid}`);
await $`git worktree add --detach -q ${base} ${REF}`.cwd(REPO);
if (AA) {
  // the working tree as it is, copied over the ref (tracked changes and new files)
  const files = (await $`git ls-files -m -o --exclude-standard`.cwd(REPO).text()).split("\n").filter(Boolean);
  for (const f of files) if (existsSync(join(REPO, f))) await Bun.write(join(base, f), Bun.file(join(REPO, f)));
}
for (const d of ["node_modules", "bench/browser/node_modules"])
  if (existsSync(join(REPO, d)) && !existsSync(join(base, d))) symlinkSync(join(REPO, d), join(base, d));
const cleanup = async () => {
  await $`git worktree remove --force ${base}`.cwd(REPO).nothrow().quiet();
};
process.on("SIGINT", async () => {
  await cleanup();
  process.exit(130);
});

// ------------------------------------------------------------------ one run
const benches: Record<string, { script: string; out: string; only: string }> = {
  table: { script: "run.ts", out: "results.json", only: FW },
  async: { script: "async.ts", out: "async.json", only: FW },
  dashboard: { script: "dashboard.ts", out: "dashboard.json", only: FW },
  control: { script: "control.ts", out: "control.json", only: FW },
};
const B = benches[BENCH];
if (!B) throw new Error(`unknown bench ${BENCH}`);

/** Runs the benchmark in `root` and returns the app's metrics, flattened ("script/create 1,000 rows"). */
async function run(root: string): Promise<Record<string, number>> {
  const dir = join(root, "bench/browser");
  for (let attempt = 1; attempt <= 3; attempt++) {
    rmSync(join(dir, B!.out), { force: true });
    if (BENCH === "table") await $`bun build.ts`.cwd(dir).quiet();
    const r = await $`timeout 1200 bun ${B!.script} --only ${B!.only} --runs ${RUNS} --throttle ${THROTTLE} ${PASS}`.cwd(dir).nothrow().quiet();
    if (r.exitCode === 0 && existsSync(join(dir, B!.out))) {
      const json = await Bun.file(join(dir, B!.out)).json();
      const out: Record<string, number> = {};
      const walk = (v: unknown, k: string) => {
        if (typeof v === "number") out[k] = v;
        else if (v !== null && typeof v === "object") for (const [kk, vv] of Object.entries(v)) walk(vv, k ? `${k}/${kk}` : kk);
      };
      walk(json.results[FW], "");
      return out;
    }
    console.error(`  ${root === REPO ? "new" : "base"}: attempt ${attempt} failed (exit ${r.exitCode})`);
  }
  throw new Error("the benchmark failed 3 times");
}

// ------------------------------------------------------------------ rounds
const samples = { base: [] as Record<string, number>[], new: [] as Record<string, number>[] };
try {
  for (let r = 1; r <= ROUNDS; r++) {
    const order = r % 2 === 1 ? (["base", "new"] as const) : (["new", "base"] as const);
    for (const v of order) samples[v].push(await run(v === "base" ? base : REPO));
    console.error(`  round ${r}/${ROUNDS} done (${order.join(" first, ")} second)`);
  }
} finally {
  await cleanup();
}

// ------------------------------------------------------------------ report
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const label = AA ? `A/A of ${REF} + working tree` : `working tree vs ${REF}`;
console.log(`\n${label} · ${BENCH} · CPU ${THROTTLE}x · ${ROUNDS} rounds of ${RUNS} runs, alternating order · noise ±${NOISE * 100}%\n`);
console.log(`${"".padEnd(34)}${"base".padStart(9)}${"new".padStart(9)}${"new÷base".padStart(10)}  rounds faster  verdict`);
for (const k of Object.keys(samples.base[0]!)) {
  const b = samples.base.map((s) => s[k]!);
  const n = samples.new.map((s) => s[k]!);
  const ratios = b.map((x, i) => (x === 0 ? 1 : n[i]! / x));
  const ratio = median(ratios);
  const faster = ratios.filter((x) => x < 1).length;
  const slower = ratios.filter((x) => x > 1).length;
  let verdict = "same";
  // every round agrees: with identical code, 6 of 6 happens ~3% of the time
  if (ROUNDS >= 6 && Math.abs(ratio - 1) > 0.01 && (faster === ROUNDS || slower === ROUNDS)) verdict = ratio < 1 ? "faster (every round)" : "slower (every round)";
  else if (Math.abs(ratio - 1) > NOISE) {
    // with fewer than 5 rounds, agreeing rounds are too likely by chance
    if (ROUNDS < 5) verdict = "unclear";
    else if (ratio < 1 && faster >= ROUNDS - 1) verdict = "FASTER";
    else if (ratio > 1 && slower >= ROUNDS - 1) verdict = "SLOWER";
    else verdict = "unclear";
  }
  const pct = `${ratio >= 1 ? "+" : ""}${((ratio - 1) * 100).toFixed(1)}%`;
  const f = (x: number) => (x >= 100 ? x.toFixed(0) : x.toFixed(2)).padStart(9);
  console.log(`${k.slice(0, 33).padEnd(34)}${f(median(b))}${f(median(n))}${pct.padStart(10)}  ${`${faster}/${ROUNDS}`.padStart(13)}  ${verdict}`);
}
await Bun.write(join(HERE, "ab.json"), JSON.stringify({ ref: REF, bench: BENCH, throttle: THROTTLE, aa: AA, samples }, null, 2));
process.exit(0);
