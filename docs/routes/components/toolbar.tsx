// /components/toolbar: role="toolbar" given its keys (src/components/toolbar.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's toolbar: role=\"toolbar\" written as ARIA has it; its controls one stop in the Tab order, the arrow keys between them.";

const CSS = `
  .toolbar {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.3rem;
    border: 1px solid var(--border-strong);
    border-radius: 10px;
  }
  .toolbar button {
    min-width: 2.2rem;
    border: 0;
    color: var(--muted-fg);
  }
  .toolbar [aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--foreground);
  }
  /* the reader's own colors (a contrast theme) have no backgrounds of the page's */
  @media (forced-colors: active) {
    .toolbar [aria-pressed="true"] {
      forced-color-adjust: none;
      background: Highlight;
    }
    .toolbar [aria-pressed="true"],
    .toolbar [aria-pressed="true"] * {
      color: HighlightText;
    }
  }
  .toolbar hr {
    align-self: stretch;
    margin: 0 0.2rem;
    border: 0;
    border-left: 1px solid var(--border-strong);
  }
`;

export default () => {
  const bold = signal(false);
  const italic = signal(false);
  const align = signal("left");
  const zoom = signal(100);
  let demo: HTMLElement | undefined;
  return (
    <ComponentPage slug="toolbar" description={description}>
      <Look css={CSS} />
      <h1>Toolbar</h1>
      <p class="lead">
        A row of controls that is one stop in the Tab order: <kbd>Tab</kbd> goes in and out, the arrow keys go between them. Write{" "}
        <code>role="toolbar"</code>, as ARIA has it; fk gives it the keys. It has no state of its own: its buttons have theirs.
      </p>
      <Demo state={`bold.value = ${bold.value} · italic.value = ${italic.value} · align.value = ${JSON.stringify(align.value)} · zoom.value = ${zoom.value}`}>
        <div ref={(el) => (demo = el)}>
          <div class="toolbar" role="toolbar" aria-label="Text">
            <button toggle={bold} aria-label="Bold">
              <b>B</b>
            </button>
            <button toggle={italic} aria-label="Italic">
              <i>I</i>
            </button>
            <hr />
            <button toggle={align} value="left">Left</button>
            <button toggle={align} value="center">Center</button>
            <button toggle={align} value="right">Right</button>
            <hr />
            <button onClick={() => (zoom.value -= 10)} aria-label="Zoom out">
              −
            </button>
            <button onClick={() => (zoom.value += 10)} aria-label="Zoom in">
              +
            </button>
          </div>
        </div>
      </Demo>
      <Code title="TextToolbar.tsx">{`
        import { signal } from "fk";

        export const TextToolbar = () => {
          const bold = signal(false);
          const align = signal("left");
          return (
            <div class="toolbar" role="toolbar" aria-label="Text">
              <button toggle={bold} aria-label="Bold"><b>B</b></button>
              <hr />
              <button toggle={align} value="left">Left</button>
              <button toggle={align} value="center">Center</button>
              <button toggle={align} value="right">Right</button>
            </div>
          );
        };
      `}</Code>
      <Code lang="css" title="toolbar.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        <div role="toolbar" aria-label="…">     // the toolbar: one Tab stop
          <button>…</button>                    // its controls: buttons, links, checkboxes
          <hr />                                // a separator, skipped
        </div>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>role="toolbar"</code>
          </b>{" "}
          written as is, on any element (given to a component, the same): its controls get <code>tabindex</code>, one <code>0</code> (the
          last one focused, the first at first), the others <code>-1</code>.
        </li>
        <li>
          <b>Its controls</b>: buttons, links, checkboxes, anything with <code>tabindex</code>; not those disabled, nor those of a dialog, a
          popover, a menu or a list inside it (their keys are theirs). Controls added later join it; the one in the Tab order, once disabled (an Undo
          used) or <code>hidden</code>, gives its stop to the next.
        </li>
        <li>
          <b>A text field or a select</b> in it is a stop of its own in the Tab order: it needs the arrow keys (the caret, its options), so{" "}
          <kbd>Tab</kbd> goes to it and out of it, and the arrow keys go between the other controls.
        </li>
        <li>
          <b>Vertical</b>: <code>aria-orientation="vertical"</code>, and <kbd>↑</kbd> <kbd>↓</kbd> move instead of <kbd>←</kbd>{" "}
          <kbd>→</kbd>.
        </li>
      </ul>

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["Tab"], "into the toolbar (the control focused last), and out of it; to a text field or a select in it, and on"],
          [["→", "←"], "the next or the previous control, from the last to the first and back (↓ ↑ when vertical)"],
          [["Home", "End"], "the first or the last control"],
        ]}
      />
      <p>In a text field, the arrow keys move the caret, and in a select they choose: they stay the field's.</p>

      <h2>Accessibility</h2>
      <p>The demo at the top, as the page has it now:</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          Name it: <code>aria-label</code>, or <code>aria-labelledby</code>.
        </li>
        <li>A button that only shows an icon needs a name too.</li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>[role="toolbar"]</code>, "the toolbar"],
          [<code>[aria-orientation="vertical"]</code>, "a vertical one"],
          [<code>[aria-pressed="true"]</code>, "a pressed toggle in it: a background alone does not show in forced colors (a contrast theme)"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes it as it is: before the script runs, each control is its own stop in the Tab order, as in a page without fk.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>role="toolbar"</code>, "any element", "written as is", "its controls one Tab stop, the arrow keys between them"],
          [<code>aria-orientation</code>, "the toolbar", <code>"vertical"</code>, "↑ and ↓ move instead"],
        ]}
      />
      <Cost bytes="570" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>A role given at run time</b> (<code>{"role={r}"}</code>, a spread): fk sees <code>role="toolbar"</code> where it is written.
        </li>
      </ul>
    </ComponentPage>
  );
};
