// The measurements: every benchmark of bench/ (bench/all.sh, gathered by
// bench/collect.ts into ../benchmarks.json), each framework as a bar.
import { For, onCleanup, onMount, signal } from "fk";
import data from "../benchmarks.json";
import { Seo } from "./seo";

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
  tone: "Tone.js",
  howler: "Howler.js",
  "use-sound": "use-sound",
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

/** Within this many times of each other, two results are a tie: this machine's noise between runs is about that. */
const TIE = 1.05;

type Kind = "first" | "tie" | "behind";
/** fk's place in a row against the best of the others: first, tied (within 5%), or behind; and by how much. */
function verdict(r: Row): { kind: Kind; text: string; rival: string; key: string; x: number } | null {
  const fk = r.values.fk;
  const others = ranked(r).filter(([f]) => !OWN.has(f));
  if (fk == null || others.length === 0) return null;
  const best = others.reduce((a, b) => (better(r, b[1], a[1]) ? b : a));
  const rival = nameOf(best[0]);
  const key = best[0];
  // the same value (0 ms against 0 ms: nothing measured) is a tie, never a ratio of nothing
  if (fk === best[1]) return { kind: "tie", text: `tied with ${rival}`, rival, key, x: 1 };
  const ahead = !better(r, best[1], fk);
  const x = ahead ? times(r, fk, best[1]) : times(r, best[1], fk);
  const n = Number.isFinite(x) ? x.toFixed(x >= 10 ? 0 : x >= 1.995 ? 1 : 2) : "∞";
  if (x < TIE) return { kind: "tie", text: `tied with ${rival}: within 5%`, rival, key, x };
  return ahead ? { kind: "first", text: `fk first · ${n}× ahead of ${rival}`, rival, key, x } : { kind: "behind", text: `${rival} first · fk ${n}× behind`, rival, key, x };
}

const fmt = (v: number, unit: string) => {
  const n = v >= 1000 ? v.toLocaleString("en", { maximumFractionDigits: 0 }) : String(v);
  return unit === "×" ? `${n}×` : unit === "req/s" ? `${n}/s` : `${n} ${unit}`;
};

/** A row's place on the page: its section's id and its label. */
const rowId = (s: Section, r: Row) => `${s.id}-${r.label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

/**
 * A row's bars: best first (the floors last), each as long as it is good
 * against the best (longer is better, whichever way the unit goes), its
 * value, and how far it is from the best.
 */
const Bars = (p: { row: Row; id: string }) => {
  const r = p.row;
  const ranks = ranked(r);
  const top = ranks.length > 0 ? ranks.reduce((a, b) => (better(r, b[1], a[1]) ? b : a)) : null;
  const entries = Object.entries(r.values)
    .filter((e): e is [string, number] => e[1] !== null)
    .sort((a, b) => Number(FLOORS.has(a[0])) - Number(FLOORS.has(b[0])) || (better(r, a[1], b[1]) ? -1 : better(r, b[1], a[1]) ? 1 : ORDER.indexOf(a[0]) - ORDER.indexOf(b[0])));
  // as good as the best: 1; the best 100% (a floor better than it, capped)
  const score = (x: number) => (top === null ? 1 : Math.min(1, times(r, x, top[1]) >= 1 ? 1 : r.lower === false ? x / top[1] : top[1] / x));
  const v = verdict(r);
  return (
    <div class="bench-row" id={p.id}>
      <div class="bench-head">
        <h3>{r.label}</h3>
        <span class="hint">{r.lower === false ? "higher is better" : "lower is better"}</span>
      </div>
      <For each={entries}>
        {([f, x]: [string, number]) => {
          const off = top !== null && !FLOORS.has(f) && f !== top[0] ? times(r, top[1], x) : null;
          return (
            <div class={`bar-line${OWN.has(f) ? " own" : ""}${FLOORS.has(f) ? " floor" : ""}${top !== null && f === top[0] ? " best" : ""}`}>
              <span class="name">{nameOf(f)}</span>
              <span class="track">
                <span class="bar" style={`width:${Math.max(1.5, score(x) * 100)}%`} />
              </span>
              <span class="value">{fmt(x, r.unit)}</span>
              <span class="off">{off === null ? "" : `${off.toFixed(off >= 10 ? 0 : off >= 1.995 ? 1 : 2)}×`}</span>
            </div>
          );
        }}
      </For>
      {v !== null ? <p class={`verdict ${v.kind}`}>{v.text}</p> : null}
    </div>
  );
};

const SectionView = (p: { s: Section }) => (
  <section class="bench" id={p.s.id}>
    <h2>{p.s.title}</h2>
    <p class="muted">{p.s.source}</p>
    <div class="bench-grid">
      <For each={p.s.rows}>{(r: Row) => <Bars row={r} id={rowId(p.s, r)} />}</For>
    </div>
  </section>
);

/** Rows where fk is measured against others: first, tied, behind. */
const score = (sections: Section[]) => {
  const v = sections.flatMap((s) => s.rows).map(verdict).filter((x) => x !== null);
  return { total: v.length, first: v.filter((x) => x.kind === "first").length, tied: v.filter((x) => x.kind === "tie").length, behind: v.filter((x) => x.kind === "behind").length };
};

/** Every row where another framework is ahead of fk by more than a tie, the largest gap first. */
const LOSSES = SECTIONS.flatMap((s) => s.rows.map((r) => ({ s, r, v: verdict(r) })))
  .filter((x) => x.v?.kind === "behind")
  .sort((a, b) => b.v!.x - a.v!.x);

/**
 * A tab, brought whole into the bar's view when it gets the focus (Tab) or is
 * clicked: the bar scrolls sideways, the page does not. The browser leaves a
 * tab whose edge shows where it is, so the focus could sit on one not seen.
 */
const reveal = (e: Event) => {
  const tab = e.currentTarget as HTMLElement;
  const bar = tab.parentElement!;
  const t = tab.getBoundingClientRect();
  const v = bar.getBoundingClientRect();
  const pad = 16;
  if (t.left < v.left) bar.scrollLeft -= v.left - t.left + pad;
  else if (t.right > v.right) bar.scrollLeft += t.right - v.right + pad;
};

/** "Edg/158.0.4370.33": "Edge 158". */
const browser = (ua: string | null) => (ua === null ? "Edge" : ua.replace(/^Edg\/(\d+).*/, "Edge $1").replace(/^Chrome\/(\d+).*/, "Chrome $1"));
const day = new Date(data.env.date + "T12:00:00Z").toLocaleDateString("en", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });

/** The sections' index, at the page's side: the one in view marked. */
const Index = (p: { sections: () => Section[] }) => {
  const current = signal("");
  onMount(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) current.value = e.target.id;
      },
      { rootMargin: "-20% 0px -70% 0px" },
    );
    const watch = () => {
      io.disconnect();
      for (const el of document.querySelectorAll("section.bench, #not-first")) io.observe(el);
    };
    watch();
    // the tabs show other sections: watch those
    const mo = new MutationObserver(watch);
    mo.observe(document.querySelector(".bench-main")!, { childList: true, subtree: true });
    onCleanup(() => (io.disconnect(), mo.disconnect()));
  });
  return (
    <nav class="toc bench-index" aria-label="Benchmark sections">
      <h4>On this page</h4>
      <a href="#not-first" aria-current={current.value === "not-first" ? "location" : undefined}>
        Where fk is not first
      </a>
      <For each={GROUPS}>
        {(g: string) => (
          <>
            {p.sections().some((s) => s.group === g) ? <h5>{g}</h5> : null}
            <For each={p.sections().filter((s) => s.group === g)}>
              {(s: Section) => (
                <a href={`#${s.id}`} aria-current={current.value === s.id ? "location" : undefined}>
                  {s.title}
                </a>
              )}
            </For>
          </>
        )}
      </For>
    </nav>
  );
};

export const Benchmarks = () => {
  const group = signal<string>("all");
  const all = score(SECTIONS);
  const shown = () => (group.value === "all" ? SECTIONS : SECTIONS.filter((s) => s.group === group.value));
  return (
    <>
      <Seo
        title="Benchmarks"
        description="fk measured against Solid, Svelte, Vue and React, and against Next.js, SvelteKit, Nuxt and SolidStart on the same blog: every number from the repository, with how it was measured."
        path="/benchmarks"
      />
      <div class="bench-page">
        <div class="bench-main">
          <h1>Benchmarks</h1>
          <p class="lead">
            Every number is measured in this repository (<code>bench/</code>, all of it with <code>bash bench/all.sh</code>), each framework
            with its own idiomatic code and compiler. Against the meta-frameworks (Next.js, SvelteKit, Nuxt, SolidStart) the same blog is built
            for production; against the UI libraries (Solid, Svelte, Vue, React) the same apps run in the page.
          </p>
          <p class="bench-env">
            Measured on fk {data.env.name}, {day}, in {browser(data.env.browser)}, with Bun {data.env.bun}, on one machine: compare within a
            chart, not across days.
          </p>
          <div class="bench-score">
            <b>{all.first}</b>
            <span>
              first, <b>{all.tied}</b> tied and <b>{all.behind}</b> behind, of {all.total} metrics
            </span>
            <small>
              A tie is within 5%: this machine's noise between runs. Each chart's bars are relative to its best, so a longer bar is better,
              whichever way the unit goes. Vanilla JS (hand-written DOM code) and Bun with no framework are shown as floors, not ranked.
            </small>
          </div>
          <section class="bench-losses" id="not-first">
            <h2>Where fk is not first</h2>
            <p class="muted">Each metric where another framework is ahead by more than a tie, the largest gap first.</p>
            <ul>
              <For each={LOSSES}>
                {(l: (typeof LOSSES)[number]) => (
                  <li>
                    <a href={`#${rowId(l.s, l.r)}`}>
                      {l.s.title}: {l.r.label}
                    </a>
                    <span>
                      {l.v!.rival} {l.v!.x.toFixed(l.v!.x >= 10 ? 0 : l.v!.x >= 1.995 ? 1 : 2)}× ahead ({fmt(l.r.values[l.v!.key]!, l.r.unit)} against fk's{" "}
                      {fmt(l.r.values.fk!, l.r.unit)})
                    </span>
                  </li>
                )}
              </For>
            </ul>
          </section>
          <nav class="bench-tabs" aria-label="Benchmark groups">
            <For each={["all", ...GROUPS]}>
              {(g: string) => {
                const s = score(g === "all" ? SECTIONS : SECTIONS.filter((x) => x.group === g));
                return (
                  <button class={() => (group.value === g ? "active" : "")} onFocus={reveal} onClick={(e) => ((group.value = g), reveal(e))}>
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
              <>
                {group.value === "all" || group.value === g ? (
                  <div class="bench-group">
                    <h4 class="eyebrow">{g}</h4>
                    <For each={SECTIONS.filter((s) => s.group === g)}>{(s: Section) => <SectionView s={s} />}</For>
                  </div>
                ) : null}
              </>
            )}
          </For>
        </div>
        <Index sections={shown} />
      </div>
    </>
  );
};
