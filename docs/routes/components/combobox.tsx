// /components/combobox: combobox and option (src/components/listbox.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's combobox: an input whose arrow keys move through its options, the active one in a signal, Enter choosing it.";

const CSS = `
  .picker {
    width: 100%;
    max-width: 20rem;
  }
  .picker input {
    box-sizing: border-box;
    width: 100%;
    padding: 0.5rem 0.7rem;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    background: var(--background);
    color: inherit;
    font: inherit;
  }
  .picker [role="listbox"] {
    max-height: 10rem;
    overflow: auto;
    margin: 0.4rem 0 0;
    padding: 0.3rem;
    border: 1px solid var(--border);
    border-radius: 8px;
    list-style: none;
  }
  .picker [role="option"] {
    padding: 0.35rem 0.55rem;
    border-radius: 6px;
    font-size: 0.875rem;
    cursor: pointer;
  }
  .picker [role="option"][aria-selected="true"] {
    background: var(--accent-bg);
  }
  /* the reader's own colors (a contrast theme) have no backgrounds of the page's */
  @media (forced-colors: active) {
    .picker [role="option"][aria-selected="true"] {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
    }
  }
  .picker [role="group"] b {
    display: block;
    padding: 0.4rem 0.55rem 0.2rem;
    color: var(--subtle);
    font: 600 0.65rem var(--mono);
    text-transform: uppercase;
  }
`;

const FRUITS = ["Apple", "Apricot", "Banana", "Blueberry", "Cherry", "Grape", "Lemon", "Mango", "Orange", "Peach", "Pear", "Plum"];

export default () => {
  const query = signal("");
  const hits = signal(FRUITS);
  const active = signal<string | null>("Apple");
  const chosen = signal("");
  let demo: HTMLElement | undefined;
  const typed = (text: string) => {
    query.value = text;
    hits.value = FRUITS.filter((f) => f.toLowerCase().includes(text.toLowerCase()));
    active.value = hits.value[0] ?? null;
  };
  const food = signal<string | null>("carrot");
  return (
    <ComponentPage slug="combobox" description={description}>
      <Look css={CSS} />
      <h1>Combobox</h1>
      <p class="lead">
        An input with a list of options under it: a search, a picker. <code>combobox</code> on the input, <code>option</code> on each
        option. The signal holds the active option's value: <kbd>↑</kbd> and <kbd>↓</kbd> move it, the pointer sets it, and{" "}
        <kbd>Enter</kbd> clicks it. The focus never leaves the input.
      </p>
      <Demo state={`active.value = ${JSON.stringify(active.value)}${chosen.value ? ` · chosen: ${chosen.value}` : ""}`}>
        <div class="picker" ref={(el) => (demo = el)}>
          <input type="text" placeholder="A fruit" aria-label="Fruit" value={query.value} onInput={(e) => typed(e.currentTarget.value)} combobox={active} />
          <ul>
            {hits.value.map((f) => (
              <li option={active} value={f} onClick={() => (chosen.value = f)}>
                {f}
              </li>
            ))}
          </ul>
        </div>
      </Demo>
      <Code title="FruitPicker.tsx">{`
        import { signal } from "fk";

        const FRUITS = ["Apple", "Apricot", "Banana", …];

        export const FruitPicker = () => {
          const hits = signal(FRUITS);
          const active = signal<string | null>("Apple");
          const typed = (text: string) => {
            hits.value = FRUITS.filter((f) => f.toLowerCase().includes(text.toLowerCase()));
            active.value = hits.value[0] ?? null;    // the first hit active, for Enter
          };
          return (
            <div class="picker">
              <input aria-label="Fruit" onInput={(e) => typed(e.currentTarget.value)} combobox={active} />
              <ul>
                {hits.value.map((f) => (
                  <li option={active} value={f} onClick={() => choose(f)}>{f}</li>
                ))}
              </ul>
            </div>
          );
        };
      `}</Code>
      <Code lang="css" title="picker.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const active = signal<string | null>(null);    // the option the keys are on

        <input combobox={active} />
        <ul>                                            // the list: the element that holds the options
          <li option={active} value="a" onClick={…}>A</li>
          <li option={active} value="b" onClick={…}>B</li>
        </ul>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>combobox</code>
          </b>{" "}
          on an <code>{"<input>"}</code>: its arrow keys and <kbd>Enter</kbd>. What it searches and which options it shows are your app's.
        </li>
        <li>
          <b>
            <code>option</code>
          </b>{" "}
          on any element: active while the signal holds its <code>value</code>.
        </li>
        <li>
          <b>The list</b> is the element that holds all of the signal's options, given <code>role="listbox"</code>; a group with a heading
          (<code>role="group"</code>) can be in between.
        </li>
        <li>
          <b>Choosing</b> is a click: <kbd>Enter</kbd> clicks the active option's link or button, or the option itself. What a choice does
          is its <code>onClick</code>, or its link.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Groups</h3>
      <p>
        Options under headings: a <code>role="group"</code> each, named by its heading. The arrows go through all of them in the page's
        order.
      </p>
      <Demo state={`food.value = ${JSON.stringify(food.value)}`}>
        <div class="picker">
          <input aria-label="Food" placeholder="↑ ↓ here" combobox={food} />
          <div>
            <div role="group" aria-label="Vegetables">
              <b>Vegetables</b>
              <div option={food} value="carrot">Carrot</div>
              <div option={food} value="leek">Leek</div>
            </div>
            <div role="group" aria-label="Fruit">
              <b>Fruit</b>
              <div option={food} value="fig">Fig</div>
              <div option={food} value="kiwi">Kiwi</div>
            </div>
          </div>
        </div>
      </Demo>
      <Code>{`
        <input aria-label="Food" combobox={food} />
        <div>
          <div role="group" aria-label="Vegetables">
            <b>Vegetables</b>
            <div option={food} value="carrot">Carrot</div>
            …
          </div>
          <div role="group" aria-label="Fruit">…</div>
        </div>
      `}</Code>

      <h3>Results that are links</h3>
      <p>
        An option holding a link: <kbd>Enter</kbd> follows the link. The docs' search (<kbd>/</kbd>) is written this way.
      </p>
      <Code>{`
        {results.value.map((r) => (
          <li option={active} value={r}>
            <a href={r.url}>{r.title}</a>
          </li>
        ))}
      `}</Code>

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["↓", "↑"], "the next option, the one before, in the page's order (around from the ends)"],
          [["Enter"], "clicks the active option (its link or button, or itself)"],
        ]}
      />
      <p>The rest of the keys are the input's: typing, moving in the text, selecting it.</p>

      <h2>Accessibility</h2>
      <p>The picker at the top, as the page has it now: press ↓ in it and watch aria-activedescendant follow.</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          <code>role="combobox"</code> and <code>aria-autocomplete="list"</code> on the input, <code>aria-controls</code> naming the list.
        </li>
        <li>
          <code>aria-activedescendant</code> names the active option: a screen reader says it while the focus stays in the input.
        </li>
        <li>
          <code>role="option"</code> and <code>aria-selected</code> on each option; the active one scrolled into view as it becomes active.
        </li>
        <li>Name the input (a label, or aria-label): its options do not name it.</li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>[role="listbox"]</code>, "the list"],
          [<code>[role="option"]</code>, "each option"],
          [<code>[aria-selected="true"]</code>, "the active option: a background alone does not show in forced colors (a contrast theme)"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes the input's role, each option's role and <code>aria-selected</code>, and the list's role when the options are
        written in the same place; <code>aria-controls</code> and <code>aria-activedescendant</code> come as the page hydrates.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>combobox</code>, <code>{"<input>"}</code>, "a signal", "its ↑ ↓ move the signal through the options, Enter clicks the active one"],
          [<code>option</code>, "any element", "a signal", "an option, active while the signal holds its value"],
          [<code>value</code>, "an option", "any value", "what it stands for, compared with ===: its id, or the item itself while it is the same object (a load makes new ones)"],
        ]}
      />
      <Cost bytes="1,082" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>A list that opens and closes</b> (<code>aria-expanded</code>): the list is shown as your app writes it. Put it in a{" "}
          <a href="/components/popover">popover</a>, or behind a condition. In a popover that is closed, <kbd>↓</kbd> and <kbd>↑</kbd>{" "}
          open it, and <kbd>Enter</kbd> is the form's.
        </li>
        <li>
          <b>A select of your own</b> (a list with its button, no input): a <a href="/components/listbox">listbox</a>. And{" "}
          <kbd>Home</kbd> and <kbd>End</kbd>.
        </li>
      </ul>
    </ComponentPage>
  );
};
