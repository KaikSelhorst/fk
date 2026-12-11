// /components/menu: menu, its button's opens, a toggle in it (src/components/menu.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's menu: a popover of actions, opened by its button, moved through with the arrow keys and a letter, closed once one is chosen.";

const CSS = `
  .menu {
    position-area: bottom span-right;
    inset: auto;
    min-width: 12rem;
    margin: 6px 0 0;
    padding: 0.35rem;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--background);
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.18);
    transition: opacity 150ms;
  }
  @starting-style {
    .menu:popover-open { opacity: 0; }
  }
  .menu[data-closing] {
    opacity: 0;
  }
  .menu [role^="menuitem"] {
    display: flex;
    width: 100%;
    padding: 0.45rem 0.6rem;
    border: 0;
    border-radius: 6px;
    background: none;
    color: inherit;
    font-size: 0.875rem;
    text-decoration: none;
  }
  .menu [role^="menuitem"]:focus-visible,
  .menu [role^="menuitem"]:hover {
    background: var(--muted-bg);
    outline: none;
  }
  .menu [role^="menuitem"]:disabled {
    opacity: 0.4;
  }
  /* a checkbox item: its mark while it is checked */
  .menu [aria-checked]::before {
    content: "✓";
    width: 1.25rem;
    visibility: hidden;
  }
  .menu [aria-checked="true"]::before {
    visibility: visible;
  }
  .menu hr {
    margin: 0.3rem 0;
    border: 0;
    border-top: 1px solid var(--border);
  }
`;

export default () => {
  const actions = signal(false);
  const wrap = signal(true);
  const did = signal("");
  let demo: HTMLElement | undefined;
  const account = signal(false);
  const view = signal(false);
  const panels = signal<string[]>(["files"]);
  return (
    <ComponentPage slug="menu" description={description}>
      <Look css={CSS} />
      <h1>Menu</h1>
      <p class="lead">
        A list of actions in a popover. <code>menu</code> on the popover, <code>opens</code> on its button; the buttons and links in it
        are its items. A <code>toggle</code> in it is an item that is checked or not.
      </p>
      <Demo state={`actions.value = ${actions.value} · wrap.value = ${wrap.value}${did.value ? ` · last: ${did.value}` : ""}`}>
        <div ref={(el) => (demo = el)}>
          <button opens={actions}>Actions ▾</button>
          <div class="menu" menu={actions}>
            <button onClick={() => (did.value = "Rename")}>Rename</button>
            <button onClick={() => (did.value = "Duplicate")}>Duplicate</button>
            <button toggle={wrap}>Wrap lines</button>
            <hr />
            <button onClick={() => (did.value = "Archive")}>Archive</button>
          </div>
        </div>
      </Demo>
      <Code title="Actions.tsx">{`
        import { signal } from "fk";

        export const Actions = () => {
          const actions = signal(false);
          const wrap = signal(true);
          return (
            <>
              <button opens={actions}>Actions ▾</button>
              <div class="menu" menu={actions}>
                <button onClick={rename}>Rename</button>
                <button onClick={duplicate}>Duplicate</button>
                <button toggle={wrap}>Wrap lines</button>
                <hr />
                <button onClick={archive}>Archive</button>
              </div>
            </>
          );
        };
      `}</Code>
      <Code lang="css" title="menu.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const open = signal(false);

        <button opens={open}>…</button>
        <div menu={open}>                     // a popover with role="menu"
          <button onClick={…}>…</button>       // an item (menuitem)
          <a href="/…">…</a>                   // an item that is a link
          <button toggle={flag}>…</button>     // an item checked or not (menuitemcheckbox)
          <hr />                              // a separator
        </div>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>menu</code>
          </b>{" "}
          on any element: a <a href="/components/popover">popover</a> with the menu's role and keys.
        </li>
        <li>
          <b>Its items</b> are the buttons and links in it (not those of a menu inside it), and any element with a <code>menuitem</code>{" "}
          role you wrote. Items added while it is open are items too.
        </li>
        <li>
          <b>An item chosen</b> closes the menu; a checkbox item stays, so several can be checked in a row.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Links and a disabled item</h3>
      <p>
        A link is an item that navigates. <code>disabled</code> (or <code>aria-disabled="true"</code> on a link) leaves an item where it
        is, skipped by the arrow keys.
      </p>
      <Demo state={`account.value = ${account.value}`}>
        <div>
          <button opens={account}>Account ▾</button>
          <div class="menu" menu={account}>
            <a href="/components/menu#links-and-a-disabled-item">Profile</a>
            <a href="/components/menu#links-and-a-disabled-item">Settings</a>
            <button disabled>Billing (soon)</button>
            <hr />
            <button>Sign out</button>
          </div>
        </div>
      </Demo>
      <Code>{`
        <div menu={account}>
          <a href="/profile">Profile</a>
          <a href="/settings">Settings</a>
          <button disabled>Billing (soon)</button>
          <hr />
          <button onClick={signOut}>Sign out</button>
        </div>
      `}</Code>

      <h3>Checkbox items</h3>
      <p>
        <code>toggle</code> in a menu: a boolean each, or one signal holding a list, each item adding or removing its value.
      </p>
      <Demo state={`panels.value = ${JSON.stringify(panels.value)}`}>
        <div>
          <button opens={view}>View ▾</button>
          <div class="menu" menu={view}>
            <button toggle={panels} value="files">Files</button>
            <button toggle={panels} value="search">Search</button>
            <button toggle={panels} value="terminal">Terminal</button>
          </div>
        </div>
      </Demo>
      <Code>{`
        const panels = signal<string[]>(["files"]);

        <div menu={view}>
          <button toggle={panels} value="files">Files</button>
          <button toggle={panels} value="search">Search</button>
          <button toggle={panels} value="terminal">Terminal</button>
        </div>
      `}</Code>

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["Enter", "Space"], "on its button: opens it, the focus on its first item; on an item: chooses it"],
          [["↓", "↑"], "the next item, the one before (around from the ends)"],
          [["Home", "End"], "the first item, the last"],
          [["a", "…", "z"], "the next item whose text starts with the letter"],
          [["Esc"], "closes it, the focus back on its button"],
          [["Tab"], "closes it, and goes on from its button"],
        ]}
      />

      <h2>Accessibility</h2>
      <p>The demo at the top, as the page has it now: open it, check "Wrap lines", and watch the roles and aria-checked.</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          <code>role="menu"</code> on it, <code>menuitem</code> on each item, <code>menuitemcheckbox</code> with{" "}
          <code>aria-checked</code> on a toggle; <code>aria-haspopup="menu"</code> on its button.
        </li>
        <li>The items are out of the Tab order: the arrow keys move between them, so the menu is one stop.</li>
        <li>
          A <a href="/components/dialog">dialog</a> opened from an item gives the focus back to the menu's button once it closes: the item
          is in a menu closed since.
        </li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>[role="menu"]</code>, "the menu"],
          [<code>[role^="menuitem"]</code>, "every item, checkbox items too"],
          [<code>[aria-checked="true"]</code>, "a checkbox item checked"],
          [<code>:focus-visible</code>, "the item the arrow keys are on"],
          [<code>:popover-open</code>, <>while it is open (it is a popover: the same <code>@starting-style</code> and <code>[data-closing]</code>)</>],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes <code>role="menu"</code> and <code>popover</code>: hidden before the script runs. The items' roles come as the
        page hydrates.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>menu</code>, "any element", "a signal", "a menu, open while the signal holds its value (is truthy, without one)"],
          [<code>opens</code>, <code>{"<button>"}</code>, "a signal", "opens it, or closes it"],
          [<code>toggle</code>, "an item", "a signal", <>a checkbox item (see <a href="/components/toggle">Toggle</a>)</>],
          [<code>value</code>, <code>menu</code>, "any value, read once", "which menu, of several on one signal"],
        ]}
      />
      <Cost bytes="1,617 (the popover's included)" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>Submenus</b> (<kbd>→</kbd> into one, <kbd>←</kbd> out), a <b>menubar</b>, and a <b>context menu</b> opened where the pointer
          is.
        </li>
        <li>
          <b>Radio items</b> (<code>menuitemradio</code>): a <code>toggle</code> with a value is a checkbox item.
        </li>
      </ul>
    </ComponentPage>
  );
};
