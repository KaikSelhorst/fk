// /components/listbox: listbox and option, alone or as a select in a popover (src/components/listbox.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's listbox: a list to choose from, the choice a signal your app owns; in a popover with its button, a select styled in every browser.";

const CSS = `
  .listbox {
    min-width: 12rem;
    max-height: 14rem;
    overflow: auto;
    margin: 0;
    padding: 0.3rem;
    list-style: none;
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    background: var(--background);
  }
  .listbox:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .listbox [role="option"] {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.4rem 0.6rem;
    border-radius: 6px;
    cursor: default;
  }
  .listbox [role="option"]:hover {
    background: var(--muted);
  }
  .listbox [aria-selected="true"] {
    background: var(--accent-bg);
    color: var(--foreground);
  }
  .listbox [aria-selected="true"]::after {
    content: "✓";
  }
  .listbox [aria-disabled="true"] {
    opacity: 0.45;
  }

  /* a select: the same list, a popover under its button, on another side where there is no room */
  .select-list[popover] {
    position-area: self-block-end span-self-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
    inset: auto;
    margin: 6px 0 0;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.18);
  }
  .select-button {
    display: inline-flex;
    justify-content: space-between;
    min-width: 12rem;
    gap: 1rem;
  }
  .select-button::after {
    content: "▾";
    color: var(--muted-fg);
  }
`;

const FRUITS = [
  { id: "apple", name: "Apple" },
  { id: "banana", name: "Banana" },
  { id: "blueberry", name: "Blueberry" },
  { id: "cherry", name: "Cherry" },
  { id: "kiwi", name: "Kiwi", out: true },
  { id: "mango", name: "Mango" },
  { id: "pear", name: "Pear" },
];
const nameOf = (id: string | null) => FRUITS.find((f) => f.id === id)?.name ?? "Pick a fruit";

export default () => {
  const fruit = signal<string | null>(null);
  const picking = signal(false);
  const size = signal("m");
  let demo: HTMLElement | undefined;
  return (
    <ComponentPage slug="listbox" description={description}>
      <Look css={CSS} />
      <h1>Listbox</h1>
      <p class="lead">
        A list to choose one option from. <code>listbox</code> on the list, <code>option</code> on each option, both given the signal:
        it holds the chosen option's <code>value</code>. In a <a href="/components/popover">popover</a> opened by its button, it is a
        select.
      </p>
      <Demo state={`fruit.value = ${JSON.stringify(fruit.value)} · picking.value = ${picking.value}`}>
        <div ref={(el) => (demo = el)}>
          <span id="fruit-label">Fruit</span>{" "}
          <button id="fruit" class="select-button" opens={picking} aria-labelledby="fruit-label fruit">
            {nameOf(fruit.value)}
          </button>
          <ul class="listbox select-list" popover={picking} listbox={fruit} aria-labelledby="fruit-label">
            {FRUITS.map((f) => (
              <li option={fruit} value={f.id} aria-disabled={f.out ? "true" : undefined}>
                {f.name}
              </li>
            ))}
          </ul>
        </div>
      </Demo>
      <Code title="FruitSelect.tsx">{`
        import { signal } from "fk";

        const FRUITS = [{ id: "apple", name: "Apple" }, { id: "kiwi", name: "Kiwi", out: true } /* … */];

        export const FruitSelect = () => {
          const fruit = signal<string | null>(null);
          const picking = signal(false);
          return (
            <>
              <span id="fruit-label">Fruit</span>
              <button id="fruit" class="select-button" opens={picking} aria-labelledby="fruit-label fruit">
                {FRUITS.find((f) => f.id === fruit.value)?.name ?? "Pick a fruit"}
              </button>
              <ul class="listbox select-list" popover={picking} listbox={fruit} aria-labelledby="fruit-label">
                {FRUITS.map((f) => (
                  <li option={fruit} value={f.id} aria-disabled={f.out ? "true" : undefined}>{f.name}</li>
                ))}
              </ul>
            </>
          );
        };
      `}</Code>
      <Code lang="css" title="listbox.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const choice = signal(null);                // the chosen option's value
        const open = signal(false);                  // a select's: its popover open

        <button opens={open}>…</button>             // a select's button
        <ul popover={open} listbox={choice}>         // the list (in a popover: a select)
          <li option={choice} value="a">…</li>       // an option, chosen while choice holds "a"
        </ul>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>listbox</code>
          </b>{" "}
          on the list: <code>role="listbox"</code>, one stop in the Tab order, the keys. Any element; the options are those inside it.
        </li>
        <li>
          <b>
            <code>option</code>
          </b>{" "}
          on each option, with its <code>value</code>: chosen while the signal holds it. <code>aria-disabled="true"</code> leaves it out of
          the keys and the clicks. A <code>{"<button>"}</code> gets <code>type="button"</code>, as <a href="/components/menu#anatomy">a menu's item</a> does: it does not send
          the form its list is in.
        </li>
        <li>
          <b>In a popover</b>: it gets the focus as the popover opens, and choosing closes it. The button with <code>opens</code> gets{" "}
          <code>aria-haspopup="listbox"</code> when the popover is the list itself.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>In the page</h3>
      <p>The same list, shown: the arrow keys choose as they move, as a group of radios does.</p>
      <Demo state={`size.value = ${JSON.stringify(size.value)}`}>
        <ul class="listbox" listbox={size} aria-label="Size">
          <li option={size} value="s">Small</li>
          <li option={size} value="m">Medium</li>
          <li option={size} value="l">Large</li>
        </ul>
      </Demo>
      <Code>{`
        const size = signal("m");

        <ul class="listbox" listbox={size} aria-label="Size">
          <li option={size} value="s">Small</li>
          <li option={size} value="m">Medium</li>
          <li option={size} value="l">Large</li>
        </ul>
      `}</Code>

      <h3>Options of any content</h3>
      <p>
        An option is any element: an icon, a line under its name. What it says out loud is its text; give it <code>aria-label</code> for
        a shorter one.
      </p>
      <Code>{`
        <li option={member} value={m} aria-label={m.name}>
          <img src={m.avatar} alt="" />
          <span>{m.name}</span>
          <small>{m.role}</small>
        </li>
      `}</Code>

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["↓", "↑"], "the next or the previous option, chosen (the disabled ones skipped)"],
          [["Home", "End"], "the first or the last option"],
          [["a–z"], "the next option that starts with what was typed (letters half a second apart, at most); one letter again goes through those it starts"],
          [["Enter", "Space"], "chooses, and closes its popover"],
          [["Esc"], "closes its popover (the browser's)"],
          [["Tab"], "closes its popover, and goes on from its button to the next field"],
        ]}
      />

      <h2>Accessibility</h2>
      <p>The demo at the top, as the page has it now:</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          The focus stays on the list; <code>aria-activedescendant</code> names the chosen option, so a screen reader says it.
        </li>
        <li>
          Name the list: <code>aria-label</code>, or <code>aria-labelledby</code> pointing at its label.
        </li>
        <li>
          Name a select's button by its label and itself, <code>aria-labelledby="fruit-label fruit"</code>: "Fruit, Apple". A{" "}
          <code>{"<label>"}</code> or an <code>aria-label</code> alone would take the place of what is chosen, as a button has no value to
          say beside its name. The ids are the page's: another select has its own.
        </li>
        <li>The chosen option is scrolled into view as the keys move.</li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>[role="listbox"]:focus-visible</code>, "the list, focused from the keyboard"],
          [<code>[aria-selected="true"]</code>, "the chosen option"],
          [<code>[aria-disabled="true"]</code>, "an option that cannot be chosen"],
          [<code>:popover-open</code>, "a select's list, open"],
          [<code>position-area</code>, "where a select's list goes around its button"],
          [<code>position-try-fallbacks</code>, "where it goes when there is no room there: without it, the browser moves it over its button"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes <code>role="listbox"</code>, <code>tabindex="0"</code>, and each option's role and <code>aria-selected</code>:
        the chosen one looks chosen before the script runs.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>listbox</code>, "any element", "a signal", "a list to choose from: the signal is the chosen option's value"],
          [<code>option</code>, "any element", "a signal", "an option, chosen while the signal holds its value"],
          [<code>value</code>, "an option", "any value", "what it stands for, compared with ===: its id, or the item itself while it is the same object (a load makes new ones)"],
          [<code>aria-disabled</code>, "an option", <code>"true"</code>, "left out of the keys and the clicks"],
          [<code>aria-orientation</code>, "the list", <code>"horizontal"</code>, "← → instead of ↑ ↓"],
        ]}
      />
      <Cost bytes="3,380 (a select: the popover's included)" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>The browser's own select</b>: <code>{"<select>"}</code> is a select already, and <code>appearance: base-select</code> styles all
          of it where the browser has it (<a href="/components/platform">The platform's own</a>). A listbox is for a list in the page, or
          a select that looks the same in every browser.
        </li>
        <li>
          <b>Several chosen</b> (<code>aria-multiselectable</code>): a signal holding a list is not a listbox's yet.
        </li>
        <li>
          <b>A list to type in</b>: that is a <a href="/components/combobox">combobox</a>.
        </li>
      </ul>
    </ComponentPage>
  );
};
