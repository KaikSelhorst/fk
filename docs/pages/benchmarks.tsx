// The measurements, with each framework as a bar (shorter is better unless said).
import { For } from "fk";

interface Row {
  label: string;
  unit: string;
  /** lower is better (else higher) */
  lower?: boolean;
  values: Record<string, number | null>;
}

const FW = ["fk", "solid", "svelte", "vue", "react"];

const Bench = (p: { title: string; source: string; rows: Row[] }) => (
  <section class="bench">
    <h2>{p.title}</h2>
    <p class="muted">{p.source}</p>
    <For each={p.rows}>
      {(row: Row) => {
        const vals = Object.values(row.values).filter((v): v is number => v !== null);
        const max = Math.max(...vals);
        const best = row.lower === false ? Math.max(...vals) : Math.min(...vals);
        return (
          <div class="bench-row">
            <h3>{row.label}</h3>
            <For each={FW.filter((f) => f in row.values)}>
              {(f: string) => {
                const v = row.values[f]!;
                return (
                  <div class={`bar-line${f === "fk" ? " own" : ""}`}>
                    <span class="name">{f}</span>
                    <span class="track">
                      <span class={`bar${v === best ? " best" : ""}`} style={`width:${v === null ? 0 : Math.max(2, (v / max) * 100)}%`} />
                    </span>
                    <span class="value">{v === null ? "—" : `${v} ${row.unit}`}</span>
                  </div>
                );
              }}
            </For>
          </div>
        );
      }}
    </For>
  </section>
);

export const Benchmarks = () => (
  <>
    <title>Benchmarks · fk</title>
    <h1>Benchmarks</h1>
    <p class="lead">
      Every number is measured in this repository (<code>bench/</code>), each framework with its own idiomatic code and compiler, in Edge with
      the CPU slowed 4× unless said. Shorter bars are better.
    </p>
    <Bench
      title="Server rendering"
      source="bench/browser/ssr.ts and hydrate.ts: a header and 1,000 rows of a Row component"
      rows={[
        { label: "render to a string", unit: "ms", values: { fk: 0.24, solid: 0.31, svelte: 0.33, vue: 1.37, react: 1.65 } },
        { label: "stream the whole page", unit: "ms", values: { fk: 0.39, solid: 1.95, vue: 1.67, react: 2.87 } },
        { label: "hydrate in the browser", unit: "ms", values: { fk: 19.9, solid: 41.6, svelte: 56.7, vue: 87.2, react: 66.9 } },
      ]}
    />
    <Bench
      title="Updates in the browser"
      source="bench/browser/run.ts (js-framework-benchmark operations): geometric mean of the JavaScript time, × the fastest"
      rows={[{ label: "table operations, geometric mean", unit: "×", values: { fk: 1.2, solid: 1.53, svelte: 2.06, vue: 3.47, react: 5.23 } }]}
    />
    <Bench
      title="Routing"
      source="bench/browser/router.ts: 100 navigations"
      rows={[
        { label: "page change", unit: "ms", values: { fk: 238, solid: 1050, vue: 1074, react: 1218 } },
        { label: "parameter change", unit: "ms", values: { fk: 110, solid: 254, vue: 359, react: 414 } },
      ]}
    />
    <Bench
      title="Bundle size"
      source="the table app, framework included, gzip"
      rows={[{ label: "whole app", unit: "kB", values: { fk: 8.2, solid: 7.1, svelte: 20.3, vue: 23.2, react: 66.0 } }]}
    />
  </>
);
