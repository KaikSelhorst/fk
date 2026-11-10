// The Lab: implementation options for the features under study, compared.
import { For, Show, signal } from "fk";
import { A, useParams } from "fk/router";
import { Code } from "../code";
import { CRITERIA, FEATURES, type Feature, type Option } from "../lab";

const total = (o: Option) => CRITERIA.reduce((s, c) => s + o.scores[c.key], 0);

/** Text with `code` in backticks, as code. */
const Text = (p: { children: string }) => p.children.split("`").map((part, i) => (i % 2 === 1 ? <code>{part}</code> : part));

export const LabIndex = () => (
  <>
    <title>Lab · fk</title>
    <h1>Lab</h1>
    <p class="lead">
      The features under study, and the ways each could be built: how an app would write it, what it gives, what it costs. Pick one, compare
      its options side by side, decide.
    </p>
    <div class="cards">
      <For each={FEATURES}>
        {(f: Feature) => (
          <A href={`/lab/${f.slug}`} class="card feature">
            <span class={`badge ${f.status}`}>{f.status}</span>
            <h2>{f.title}</h2>
            <p>{f.question}</p>
            <small>{f.options.length} options</small>
          </A>
        )}
      </For>
    </div>
  </>
);

/** The criteria as bars, one column per option. */
const Matrix = (p: { feature: Feature }) => (
  <div class="matrix" style={`--cols:${p.feature.options.length}`}>
    <span />
    <For each={p.feature.options}>{(o: Option) => <b class={o.recommended ? "rec" : ""}>{o.name}</b>}</For>
    <For each={CRITERIA}>
      {(c: (typeof CRITERIA)[number]) => (
        <>
          <span class="crit" title={c.hint}>
            {c.label}
            <small>{c.hint}</small>
          </span>
          <For each={p.feature.options}>
            {(o: Option) => (
              <span class="score">
                <span class="track">
                  <span class="bar" style={`width:${(o.scores[c.key] / 5) * 100}%`} />
                </span>
                <span class="value">{o.scores[c.key]}</span>
              </span>
            )}
          </For>
        </>
      )}
    </For>
    <span class="crit total">Total</span>
    <For each={p.feature.options}>{(o: Option) => <span class="score total">{total(o)} / 25</span>}</For>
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

export const LabFeature = () => {
  const params = useParams<"/lab/:feature">();
  const feature = () => FEATURES.find((f) => f.slug === params.value.feature);
  // side by side, or one option at a time (its tab)
  const view = signal<"side" | "tabs">("side");
  const tab = signal(0);
  return (
    <Show when={feature()} fallback={<p>No such feature.</p>}>
      {(f: Feature) => (
        <>
          <title>{f.title} · Lab · fk</title>
          <p class="crumbs">
            <A href="/lab">Lab</A> / {f.title}
          </p>
          <h1>{f.title}</h1>
          <p class="lead">{f.question}</p>
          <Matrix feature={f} />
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
              <div class="options" style={`--cols:${f.options.length}`}>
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
        </>
      )}
    </Show>
  );
};
