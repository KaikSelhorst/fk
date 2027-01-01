// /components/menu: menu, its button's opens, a toggle in it, a submenu, a menubar and a context menu
// (src/components/menu.ts, menubar.ts; contextmenu in popup.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description =
  "fk's menu: a popover of actions, opened by its button, moved through with the arrow keys and a letter, closed once one is chosen; submenus, a menubar and a context menu.";

const CSS = `
  .menu {
    /* under its button, on another side where there is no room; its text's direction, as the arrow keys */
    position-area: self-block-end span-self-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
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
  /* the reader's own colors (a contrast theme) have no backgrounds of the page's */
  @media (forced-colors: active) {
    .menu [role^="menuitem"]:focus-visible {
      forced-color-adjust: none;
      background: Highlight;
      color: HighlightText;
    }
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
  /* a submenu: beside its item */
  .menu .menu {
    position-area: self-inline-end span-self-block-end;
    position-try-fallbacks: flip-inline, flip-block, flip-block flip-inline;
    margin: 0;
    margin-inline-start: 4px;
  }
  .menubar {
    display: flex;
    gap: 0.25rem;
  }
  /* a context menu: where the pointer is (fk places it), no anchor */
  .menu.at-pointer {
    position-area: none;
    margin: 0;
  }
  .area {
    display: grid;
    place-items: center;
    height: 8rem;
    border: 1px dashed var(--border);
    border-radius: 10px;
    color: var(--muted);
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
  const more = signal(false);
  const share = signal(false);
  const file = signal(false);
  const edit = signal(false);
  const recent = signal(false);
  const context = signal(false);
  const picked = signal("");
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
          <b>Its items</b> are the buttons and links in it (not those of a menu or a dialog inside it), and any element with a <code>menuitem</code>{" "}
          role you wrote. Items added while it is open are items too.
        </li>
        <li>
          <b>
            A <a href="/components/dialog">dialog</a>
          </b>{" "}
          written in the menu beside the item that <code>opens</code> it (the two in one component): the menu stays open under it, and closes
          with it. One that opens later, once something has loaded, goes outside the menu, which is closed by then and hides what is in it.
        </li>
        <li>
          <b>An item chosen</b> closes the menu; a checkbox item stays, so several can be checked in a row.
        </li>
        <li>
          <b>In a form</b>, an item does not send it: it gets <code>type="button"</code>, unless it has a <code>type</code>, a{" "}
          <code>name</code>, a <code>form</code> or a <code>formaction</code>, or a form of its own in the menu.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Links and a disabled item</h3>
      <p>
        A link is an item that navigates. <code>disabled</code> (or <code>aria-disabled="true"</code> on a link) leaves an item where it
        is, skipped by the arrow keys; <code>hidden</code> leaves it out.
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

      <h3>A submenu</h3>
      <p>
        A <code>menu</code> written in a menu, opened by one of its items (<code>opens</code>), is a submenu: <kbd>→</kbd> on its item
        opens it, <kbd>←</kbd> or <kbd>Esc</kbd> closes it, the pointer resting on its item opens it, and an item chosen in it closes every
        menu it is in. Beside its item, with CSS: <code>position-area: self-inline-end span-self-block-end</code>, at the left in a
        right-to-left page, where <kbd>←</kbd> is the key that opens it.
      </p>
      <Demo state={`more.value = ${more.value} · share.value = ${share.value}${picked.value ? ` · last: ${picked.value}` : ""}`}>
        <div>
          <button opens={more}>More ▾</button>
          <div class="menu" menu={more}>
            <button onClick={() => (picked.value = "Duplicate")}>Duplicate</button>
            <button opens={share}>Share ▸</button>
            <div class="menu" menu={share}>
              <button onClick={() => (picked.value = "Email")}>Email</button>
              <button onClick={() => (picked.value = "Copy link")}>Copy link</button>
            </div>
            <button onClick={() => (picked.value = "Archive")}>Archive</button>
          </div>
        </div>
      </Demo>
      <Code>{`
        <button opens={more}>More ▾</button>
        <div menu={more}>
          <button onClick={duplicate}>Duplicate</button>
          <button opens={share}>Share ▸</button>
          <div menu={share}>
            <button onClick={email}>Email</button>
            <button onClick={copyLink}>Copy link</button>
          </div>
          <button onClick={archive}>Archive</button>
        </div>
      `}</Code>

      <h3>A menubar</h3>
      <p>
        <code>role="menubar"</code>, ARIA's attribute written as is (as a <a href="/components/toolbar">toolbar</a>'s): its buttons, each
        opening a menu, are one stop in the Tab order. <kbd>←</kbd> <kbd>→</kbd> move between them, <kbd>↓</kbd> opens one's menu, and with
        a menu open, <kbd>←</kbd> <kbd>→</kbd> and the pointer go to the next one's. No signal of its own: its menus have theirs.
      </p>
      <Demo state={`file.value = ${file.value} · edit.value = ${edit.value} · recent.value = ${recent.value}`}>
        <div class="menubar" role="menubar">
          <button opens={file}>File</button>
          <div class="menu" menu={file}>
            <button onClick={() => (picked.value = "New")}>New</button>
            <button opens={recent}>Open recent ▸</button>
            <div class="menu" menu={recent}>
              <button onClick={() => (picked.value = "notes.md")}>notes.md</button>
              <button onClick={() => (picked.value = "todo.md")}>todo.md</button>
            </div>
            <button onClick={() => (picked.value = "Save")}>Save</button>
          </div>
          <button opens={edit}>Edit</button>
          <div class="menu" menu={edit}>
            <button onClick={() => (picked.value = "Undo")}>Undo</button>
            <button onClick={() => (picked.value = "Redo")}>Redo</button>
          </div>
        </div>
      </Demo>
      <Code>{`
        <div role="menubar">
          <button opens={file}>File</button>
          <div menu={file}>
            <button onClick={create}>New</button>
            <button opens={recent}>Open recent ▸</button>
            <div menu={recent}>…</div>
            <button onClick={save}>Save</button>
          </div>
          <button opens={edit}>Edit</button>
          <div menu={edit}>…</div>
        </div>
      `}</Code>

      <h3>A context menu</h3>
      <p>
        <code>contextmenu</code> on an element, given the menu's signal (HTML's old attribute, which named a menu): a right click, a long
        press, the <kbd>ContextMenu</kbd> key or <kbd>Shift</kbd>+<kbd>F10</kbd> in it opens the menu where the pointer is, kept on the screen.
        fk places it (<code>position: fixed</code> and its <code>inset</code>, written on it while it is open); opened another way, it is
        where its CSS puts it.
      </p>
      <Demo state={`context.value = ${context.value}${picked.value ? ` · last: ${picked.value}` : ""}`}>
        <div>
          <div class="area" contextmenu={context} tabindex="0">
            Right click here
          </div>
          <div class="menu at-pointer" menu={context}>
            <button onClick={() => (picked.value = "Rename")}>Rename</button>
            <button onClick={() => (picked.value = "Delete")}>Delete</button>
          </div>
        </div>
      </Demo>
      <Code>{`
        <div class="area" contextmenu={context} tabindex="0">Right click here</div>
        <div menu={context}>
          <button onClick={rename}>Rename</button>
          <button onClick={remove}>Delete</button>
        </div>

        /* no anchor: fk places it */
        [role="menu"] { position-area: none; margin: 0; }
      `}</Code>

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["Enter", "Space"], "on its button: opens it, the focus on its first item; on an item: chooses it"],
          [["↓", "↑"], "the next item, the one before (around from the ends)"],
          [["Home", "End"], "the first item, the last"],
          [["a", "…", "z"], "the next item whose text starts with the letter"],
          [["Esc"], "closes it (a submenu alone), the focus back on its button"],
          [["Tab"], "closes it (with every menu it is in), and goes on from its button"],
          [["→"], "on a submenu's item: opens it, the focus on its first item; in a menubar's menu, the next item's menu"],
          [["←"], "in a submenu: closes it, the focus back on its item; in a menubar's menu, the item's before"],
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
          A submenu's item has <code>aria-haspopup="menu"</code> and the platform's <code>aria-expanded</code>; a menubar's buttons are{" "}
          <code>menuitem</code>s, one of them in the Tab order.
        </li>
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
          [<code>:focus-visible</code>, "the item the arrow keys are on: a background alone does not show in forced colors (a contrast theme)"],
          [<code>position-area</code>, "where it goes around its button"],
          [<code>position-try-fallbacks</code>, "where it goes when there is no room there: without it, the browser moves it over its button"],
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
          [<code>value</code>, <code>menu</code>, "any value", "which menu, of several on one signal"],
          [<code>role="menubar"</code>, "any element", "", "a menubar: its buttons one Tab stop, ← → between them, ↓ opening their menus"],
          [<code>contextmenu</code>, "any element", "a signal", "a right click, a long press or the ContextMenu key in it opens the menu of the same signal, where the pointer is. A field keeps its value"],
        ]}
      />
      <Cost bytes="3,021 (the popover's included; a menubar +396, a context menu +423)" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>A menu kept from going off the screen</b> beside its button or item: that is CSS's (<code>position-try-fallbacks</code>, as
          here). Only a context menu, placed by fk, is moved back onto it.
        </li>
        <li>
          <b>Radio items</b> (<code>menuitemradio</code>): a <code>toggle</code> with a value is a checkbox item.
        </li>
      </ul>
    </ComponentPage>
  );
};
