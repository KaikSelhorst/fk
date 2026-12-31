// /components: how fk's unstyled components work, and a card for each (its page: routes/components/<slug>.tsx).
import { For, signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { COMPONENTS, type ComponentDoc } from "../../components";
import { Seo } from "../../pages/seo";
import { Demo, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const CSS = `
  .how {
    display: flex;
    gap: 0.25rem;
  }
  .how [aria-pressed="true"] {
    background: var(--accent-bg);
  }
`;

export default () => {
  const size = signal("m");
  let demo: HTMLElement | undefined;
  return (
    <>
      <Seo
        title="Components"
        description="fk's unstyled components: a dialog, popover, menu, tooltip, toast, accordion, tabs, toggle and combobox, as attributes tied to a signal."
        path="/components"
      />
      <Look css={CSS} />
      <h1>Components</h1>
      <p class="lead">
        A dialog, a menu, tabs, a combobox: the behavior and the accessibility, no look. Each is an attribute on the platform's own
        element, tied to a signal your app owns. fk gives the roles, the <code>aria-*</code>, the keys and the focus; you style the state
        HTML and ARIA already have.
      </p>
      <ul class="ui-cards">
        <For each={COMPONENTS}>
          {(c: ComponentDoc) => (
            <li>
              <a href={`/components/${c.slug}`}>
                <b>{c.title}</b>
                <span>{c.blurb}</span>
                {c.attrs.length > 0 && <small>{c.attrs.join(" · ")}</small>}
              </a>
            </li>
          )}
        </For>
      </ul>

      <h2>How they work</h2>
      <p>
        Three buttons and a signal. Click one, and watch both sides: the signal your app reads, and the HTML fk keeps in step with it.
      </p>
      <Demo state={`size.value = ${JSON.stringify(size.value)}`}>
        <div class="how" role="group" aria-label="Size" ref={(el) => (demo = el)}>
          <button toggle={size} value="s">S</button>
          <button toggle={size} value="m">M</button>
          <button toggle={size} value="l">L</button>
        </div>
      </Demo>
      <LiveHtml of={() => demo} />
      <Code title="Size.tsx">{`
        const size = signal("m");

        <div role="group" aria-label="Size">
          <button toggle={size} value="s">S</button>
          <button toggle={size} value="m">M</button>
          <button toggle={size} value="l">L</button>
        </div>
      `}</Code>

      <h3>The state is your signal</h3>
      <p>
        Written on the element: <code>{"modal={open}"}</code>, <code>{"tab={view}"}</code>. Your app reads it and sets it as any
        signal; a click, <kbd>Esc</kbd>, a click outside and the arrow keys set the same one. There is no state inside, and no{" "}
        <code>onChange</code>.
      </p>
      <Code>{`
        const open = signal(false);

        <button opens={open}>Edit</button>
        <dialog modal={open}>…</dialog>

        open.value = false;   // closes it, from anywhere
      `}</Code>

      <h3>value says what an element stands for</h3>
      <p>
        Several elements on one signal each name their <code>value</code>: the tab and its panel, the dialogs that take turns, the
        options. Without one, the signal is a boolean (or any value: on while truthy). A signal holding a list has several on at once: the
        formats pressed, the toasts shown, the sections open.
      </p>
      <Code>{`
        const view = signal("code");
        <button tab={view} value="code">Code</button>
        <section tabpanel={view} value="code">…</section>

        const marks = signal(["bold"]);
        <button toggle={marks} value="bold">B</button>
        <button toggle={marks} value="italic">I</button>
      `}</Code>

      <h3>The platform's elements</h3>
      <p>
        A <code>{"<dialog>"}</code>, a <code>popover</code>, a <code>{"<button>"}</code>, an <code>{"<input>"}</code>, a{" "}
        <code>{"<details>"}</code>, written as HTML. fk adds what HTML lacks and nothing it has: the top layer, the focus, <kbd>Esc</kbd>{" "}
        stay the browser's. What HTML already does alone is no component of fk's: see <a href="/components/platform">The platform's own</a>.
      </p>

      <h3>Styled by the state</h3>
      <p>No class names and no look of fk's: the state is in attributes your CSS already reads.</p>
      <Ref
        head={["Selector", "When"]}
        rows={[
          [<><code>[open]</code>, <code>:popover-open</code></>, "a dialog, a popover, a section open"],
          [<code>[aria-selected="true"]</code>, "the tab selected, the option active"],
          [<><code>[aria-pressed="true"]</code>, <code>[aria-checked="true"]</code></>, "a toggle pressed, a menu's checkbox checked"],
          [<code>[hidden]</code>, "the other tabs' panels"],
          [<code>[data-closing]</code>, "while a dialog's or a popover's exit plays (fk waits for the animations it starts)"],
        ]}
      />

      <h3>Right before the script runs</h3>
      <p>
        The server writes the same state into the HTML: the tab selected and the other panels hidden, the toggles pressed, the sections
        open, the roles and the ids that tie a tab to its panel. The keys come with the script.
      </p>

      <h3>Only what you use</h3>
      <p>
        No import, no wrapper: the compiler sees the attribute and brings in its module. An app that writes none carries none of their
        code; one that does carries only theirs. So it is written on the element, or on a component that spreads its props on one:
        in an object spread on it (<code>{'<button {...tabOf("log")}>'}</code>) the compiler does not see it, it does nothing, and{" "}
        <code>fk dev</code> says so.
      </p>
      <Ref
        head={["Component", "gzip"]}
        rows={[
          ["Dialog", "1,397 B"],
          ["Popover", "1,357 B"],
          ["Menu (its popover included)", "2,119 B"],
          ["Menubar (its menus not included)", "376 B"],
          ["Context menu (its menu not included)", "295 B"],
          ["Tooltip", "923 B"],
          ["Toast", "783 B"],
          ["Accordion", "263 B"],
          ["Tabs", "1,286 B"],
          ["Toggle", "549 B"],
          ["Combobox", "947 B"],
          ["Listbox, as a select (its popover included)", "2,502 B"],
          ["Toolbar", "519 B"],
        ]}
      />
      <p class="note">
        Each over the same app without it, built as <code>fk build</code> does; measured by <code>bench/meta/components.ts</code>.
      </p>
    </>
  );
};
