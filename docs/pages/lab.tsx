// The Lab: implementation options for the features under study, compared.
// The data comes from the routes' load (routes/lab): it is not in the
// browser's bundle, only in the pages that show it.
import { For, Show, signal } from "fk";
import { A } from "fk/router";
import { Code } from "../code";
import type { CriterionInfo as Criterion, Feature, Option, Prior } from "../lab";

const total = (o: Option, criteria: Criterion[]) => criteria.reduce((s, c) => s + (o.scores[c.key] ?? 0), 0);

/** Text with `code` in backticks, as code. */
const Text = (p: { children: string }) => p.children.split("`").map((part, i) => (i % 2 === 1 ? <code>{part}</code> : part));

/** A feature, as the Lab's index lists it. */
export interface FeatureSummary {
  slug: string;
  title: string;
  question: string;
  status: Feature["status"];
  count: number;
}

export const LabIndex = (p: { features: FeatureSummary[] }) => (
  <>
    <title>Lab · fk</title>
    <h1>Lab</h1>
    <p class="lead">
      The features under study, and the ways each could be built: how an app would write it, what it gives, what it costs. Pick one, compare
      its options side by side, decide.
    </p>
    <div class="cards">
      <For each={p.features}>
        {(f: FeatureSummary) => (
          <A href={`/lab/${f.slug}`} class="card feature">
            <span class={`badge ${f.status}`}>{f.status}</span>
            <h2>{f.title}</h2>
            <p>{f.question}</p>
            <small>{f.count} options</small>
          </A>
        )}
      </For>
    </div>
  </>
);

/** The criteria as bars, one column per option. */
const Matrix = (p: { feature: Feature; criteria: Criterion[] }) => (
  <div class="matrix" style={`--cols:${p.feature.options.length}`}>
    <span />
    <For each={p.feature.options}>{(o: Option) => <b class={o.recommended ? "rec" : ""}>{o.name}</b>}</For>
    <For each={p.criteria}>
      {(c: Criterion) => (
        <>
          <span class="crit" title={c.hint}>
            {c.label}
            <small>{c.hint}</small>
          </span>
          <For each={p.feature.options}>
            {(o: Option) => (
              <span class="score">
                <span class="track">
                  <span class="bar" style={`width:${((o.scores[c.key] ?? 0) / 5) * 100}%`} />
                </span>
                <span class="value">{o.scores[c.key]}</span>
              </span>
            )}
          </For>
        </>
      )}
    </For>
    <span class="crit total">Total</span>
    <For each={p.feature.options}>{(o: Option) => <span class="score total">{total(o, p.criteria)} / {p.criteria.length * 5}</span>}</For>
  </div>
);

const OptionCard = (p: { option: Option; chosen?: boolean }) => (
  <article class={`card option${p.chosen ? " chosen" : p.option.recommended ? " recommended" : ""}`}>
    <header>
      <h3>{p.option.name}</h3>
      {p.chosen ? <span class="badge built">chosen</span> : p.option.recommended ? <span class="badge decided">recommended</span> : null}
    </header>
    <p>
      <Text>{p.option.summary}</Text>
    </p>
    <Code>{p.option.code}</Code>
    <ul class="pros">
      <For each={p.option.pros}>
        {(t: string) => (
          <li>
            <Text>{t}</Text>
          </li>
        )}
      </For>
    </ul>
    <ul class="cons">
      <For each={p.option.cons}>
        {(t: string) => (
          <li>
            <Text>{t}</Text>
          </li>
        )}
      </For>
    </ul>
    <p class="cost">
      <b>Cost</b> {p.option.cost}
    </p>
  </article>
);

export const LabFeature = (p: { feature: Feature; criteria: Criterion[] }) => {
  // side by side, or one option at a time (its tab)
  const view = signal<"side" | "tabs">("side");
  const tab = signal(0);
  return (
    <Show when={p.feature}>
      {(f: Feature) => (
        <>
          <title>{f.title} · Lab · fk</title>
          <p class="crumbs">
            <A href="/lab">Lab</A> / {f.title}
          </p>
          <h1>{f.title}</h1>
          <p class="lead">{f.question}</p>
          <Show when={f.notes}>
            {(notes: string[]) => (
              <div class="notes">
                <b>Whichever option is chosen</b>
                <ul>
                  <For each={notes}>
                    {(t: string) => (
                      <li>
                        <Text>{t}</Text>
                      </li>
                    )}
                  </For>
                </ul>
              </div>
            )}
          </Show>
          <Matrix feature={f} criteria={p.criteria} />
          <div class="toolbar">
            <div class="segmented">
              <button class={view.value === "side" ? "on" : ""} onClick={() => (view.value = "side")}>
                Side by side
              </button>
              <button class={view.value === "tabs" ? "on" : ""} onClick={() => (view.value = "tabs")}>
                One at a time
              </button>
            </div>
          </div>
          <Show
            when={view.value === "tabs"}
            fallback={
              <div class={f.options.length > 3 ? "options many" : "options"} style={`--cols:${f.options.length}`}>
                <For each={f.options}>{(o: Option) => <OptionCard option={o} chosen={o.id === f.chosen} />}</For>
              </div>
            }
          >
            <div class="tabs">
              <For each={f.options}>
                {(o: Option, i: { value: number }) => (
                  <button class={tab.value === i.value ? "on" : ""} onClick={() => (tab.value = i.value)}>
                    {o.name}
                  </button>
                )}
              </For>
            </div>
            {/* keyed: the selected option's card made anew (its code block is computed once) */}
            <Show when={f.options[tab.value]}>{(o: Option) => <OptionCard option={o} chosen={o.id === f.chosen} />}</Show>
          </Show>
          <Show when={f.frameworks}>
            {(frameworks: Prior[]) => (
              <section class="prior">
                <h2>How frameworks do it</h2>
                <p>Each framework's way today, and what its users complain about most in issues and discussions.</p>
                <div class="options many">
                  <For each={frameworks}>
                    {(fw: Prior) => (
                      <article class="card option">
                        <header>
                          <h3>{fw.name}</h3>
                        </header>
                        <Code>{fw.code}</Code>
                        <ul class="cons">
                          <For each={fw.complaints}>
                            {(t: string) => (
                              <li>
                                <Text>{t}</Text>
                              </li>
                            )}
                          </For>
                        </ul>
                      </article>
                    )}
                  </For>
                </div>
              </section>
            )}
          </Show>
        </>
      )}
    </Show>
  );
};
