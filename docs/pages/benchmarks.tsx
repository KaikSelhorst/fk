// The measurements: every benchmark of bench/ (bench/all.sh, gathered by
// bench/collect.ts into ../benchmarks.json), each framework as a bar.
import { For, signal } from "fk";
import data from "../benchmarks.json";

interface Row {
  label: string;
  unit: string;
  /** false: higher is better */
  lower?: boolean;
  values: Record<string, number | null>;
}
interface Section {
  id: string;
  group: string;
  title: string;
  source: string;
  rows: Row[];
}

const SECTIONS = data.sections as Section[];
const GROUPS = [...new Set(SECTIONS.map((s) => s.group))];

/** Display names, in the order bars are shown. */
const NAMES: Record<string, string> = {
  fk: "fk",
  "fk-hono": "fk + Hono",
  vanilla: "vanilla JS",
  bun: "Bun alone",
  solid: "Solid",
  svelte: "Svelte",
  vue: "Vue",
  react: "React",
  preact: "Preact",
  alien: "alien-signals",
  next: "Next.js",
  sveltekit: "SvelteKit",
  nuxt: "Nuxt",
  solidstart: "SolidStart",
  paraglide: "Paraglide",
  "use-intl": "next-intl (use-intl)",
};
const ORDER = Object.keys(NAMES);
const nameOf = (f: string) => NAMES[f] ?? f;
/** The floors to compare against (vanilla JS, Bun with no framework), not frameworks in the ranking. */
const FLOORS = new Set(["vanilla", "bun"]);
/** fk itself in another setup (a router mounted): shown, not a rival of fk. */
const OWN = new Set(["fk", "fk-hono"]);
const ranked = (r: Row) => Object.entries(r.values).filter((e): e is [string, number] => e[1] !== null && !FLOORS.has(e[0]));

const better = (r: Row, a: number, b: number) => (r.lower === false ? a > b : a < b);
/** How many times better `a` is than `b` (≥ 1 when a is better). */
const times = (r: Row, a: number, b: number) => (r.lower === false ? a / b : b / a);

/** fk's place in a row: first (and by how much), or behind whom. */
function verdict(r: Row): { first: boolean; text: string } | null {
  const fk = r.values.fk;
  const others = ranked(r).filter(([f]) => !OWN.has(f));
  if (fk == null || others.length === 0) return null;
  const best = others.reduce((a, b) => (better(r, b[1], a[1]) ? b : a));
  if (!better(r, best[1], fk)) {
    const x = times(r, fk, best[1]);
    return { first: true, text: x < 1.05 ? `fk first, close to ${nameOf(best[0])}` : `fk first · ${x.toFixed(x >= 10 ? 0 : 1)}× ahead of ${nameOf(best[0])}` };
  }
  return { first: false, text: `${nameOf(best[0])} first · fk ${times(r, best[1], fk).toFixed(2)}× behind` };
}

const fmt = (v: number, unit: string) => {
  const n = v >= 1000 ? v.toLocaleString("en", { maximumFractionDigits: 0 }) : String(v);
  return unit === "×" ? `${n}×` : unit === "req/s" ? `${n}/s` : `${n} ${unit}`;
};

const Bars = (p: { row: Row }) => {
  const r = p.row;
  const entries = Object.entries(r.values)
    .filter((e): e is [string, number] => e[1] !== null)
    .sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
  const max = Math.max(...entries.map((e) => e[1]));
  const ranks = ranked(r);
  const best = ranks.length > 0 ? ranks.reduce((a, b) => (better(r, b[1], a[1]) ? b : a))[0] : "";
  const v = verdict(r);
  return (
    <div class="bench-row">
      <div class="bench-head">
        <h3>{r.label}</h3>
        <span class="hint">{r.lower === false ? "higher is better" : "lower is better"}</span>
      </div>
      <For each={entries}>
        {([f, x]: [string, number]) => (
          <div class={`bar-line${OWN.has(f) ? " own" : ""}${FLOORS.has(f) ? " floor" : ""}${f === best ? " best" : ""}`}>
            <span class="name">{nameOf(f)}</span>
            <span class="track">
              <span class="bar" style={`width:${Math.max(1.5, (x / max) * 100)}%`} />
            </span>
            <span class="value">{fmt(x, r.unit)}</span>
          </div>
        )}
      </For>
      {v !== null ? <p class={`verdict${v.first ? " first" : ""}`}>{v.text}</p> : null}
    </div>
  );
};

const SectionView = (p: { s: Section }) => (
  <section class="bench" id={p.s.id}>
    <h2>{p.s.title}</h2>
    <p class="muted">{p.s.source}</p>
    <div class="bench-grid">
      <For each={p.s.rows}>{(r: Row) => <Bars row={r} />}</For>
    </div>
  </section>
);

/** Rows where fk is measured, and those where it comes first (vanilla JS aside). */
const score = (sections: Section[]) => {
  const rows = sections.flatMap((s) => s.rows).filter((r) => verdict(r) !== null);
  return { total: rows.length, first: rows.filter((r) => verdict(r)!.first).length };
};

export const Benchmarks = () => {
  const group = signal<string>("all");
  const all = score(SECTIONS);
  return (
    <>
      <title>Benchmarks · fk</title>
      <h1>Benchmarks</h1>
      <p class="lead">
        Every number is measured in this repository (<code>bench/</code>, all of it with <code>bash bench/all.sh</code>), each framework with its
        own idiomatic code and compiler, in Edge, with Bun {data.env.bun}. Against the meta-frameworks (Next.js, SvelteKit, Nuxt, SolidStart) the
        same blog is built for production; against the UI libraries (Solid, Svelte, Vue, React) the same apps run in the page.
      </p>
      <div class="bench-score">
        <b>
          {all.first} of {all.total}
        </b>
        <span>metrics where fk comes first</span>
        <small>vanilla JS (hand-written DOM code) and Bun with no framework shown as floors, not ranked</small>
      </div>
      <nav class="bench-tabs" aria-label="Benchmark groups">
        <For each={["all", ...GROUPS]}>
          {(g: string) => {
            const s = score(g === "all" ? SECTIONS : SECTIONS.filter((x) => x.group === g));
            return (
              <button class={() => (group.value === g ? "active" : "")} onClick={() => (group.value = g)}>
                {g === "all" ? "Everything" : g}
                <small>
                  {s.first}/{s.total}
                </small>
              </button>
            );
          }}
        </For>
      </nav>
      <For each={GROUPS}>
        {(g: string) => (
          <>{(group.value === "all" || group.value === g) ? <>
            <div class="bench-group">
              <h4 class="eyebrow">{g}</h4>
              <For each={SECTIONS.filter((s) => s.group === g)}>{(s: Section) => <SectionView s={s} />}</For>
            </div>
          </> : null}</>
        )}
      </For>
    </>
  );
};
