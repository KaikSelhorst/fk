// /components/toggle: toggle on a button (src/components/toggle.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's toggle: a button pressed while a signal holds its value: a boolean flipped, one of a group, or each its own in a list.";

const CSS = `
  .group {
    display: inline-flex;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    overflow: hidden;
  }
  .group button {
    min-width: 2.4rem;
    border: 0;
    border-radius: 0;
    color: var(--muted-fg);
  }
  .group button + button {
    border-left: 1px solid var(--border-strong);
  }
  .group [aria-pressed="true"] {
    background: var(--accent-bg);
    color: var(--foreground);
  }
  /* the reader's own colors (a contrast theme) have no backgrounds of the page's */
  @media (forced-colors: active) {
    .group [aria-pressed="true"] {
      forced-color-adjust: none;
      background: Highlight;
    }
    .group [aria-pressed="true"],
    .group [aria-pressed="true"] * {
      color: HighlightText;
    }
  }
`;

export default () => {
  const bold = signal(false);
  const align = signal("left");
  const marks = signal<string[]>(["bold"]);
  let demo: HTMLElement | undefined;
  return (
    <ComponentPage slug="toggle" description={description}>
      <Look css={CSS} />
      <h1>Toggle</h1>
      <p class="lead">
        A button that is pressed or not. <code>toggle</code> on the button: without a value, it flips a boolean; with one, it sets the
        signal to it (one pressed in a group); on a signal holding a list, it adds or removes its value.
      </p>
      <Demo state={`bold.value = ${bold.value} · align.value = ${JSON.stringify(align.value)} · marks.value = ${JSON.stringify(marks.value)}`}>
        <div ref={(el) => (demo = el)}>
          <div class="group">
            <button toggle={bold} aria-label="Bold">
              <b>B</b>
            </button>
          </div>{" "}
          <div class="group" role="group" aria-label="Alignment">
            <button toggle={align} value="left">Left</button>
            <button toggle={align} value="center">Center</button>
            <button toggle={align} value="right">Right</button>
          </div>{" "}
          <div class="group" role="group" aria-label="Marks">
            <button toggle={marks} value="bold">
              <b>B</b>
            </button>
            <button toggle={marks} value="italic">
              <i>I</i>
            </button>
            <button toggle={marks} value="underline">
              <u>U</u>
            </button>
          </div>
        </div>
      </Demo>
      <Code title="Format.tsx">{`
        import { signal } from "fk";

        export const Format = () => {
          const bold = signal(false);
          const align = signal("left");
          const marks = signal<string[]>(["bold"]);
          return (
            <>
              <div class="group">
                <button toggle={bold} aria-label="Bold"><b>B</b></button>
              </div>
              <div class="group" role="group" aria-label="Alignment">
                <button toggle={align} value="left">Left</button>
                <button toggle={align} value="center">Center</button>
                <button toggle={align} value="right">Right</button>
              </div>
              <div class="group" role="group" aria-label="Marks">
                <button toggle={marks} value="bold"><b>B</b></button>
                <button toggle={marks} value="italic"><i>I</i></button>
                <button toggle={marks} value="underline"><u>U</u></button>
              </div>
            </>
          );
        };
      `}</Code>
      <Code lang="css" title="group.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Ref
        head={["The signal", "Written", "A click"]}
        rows={[
          [<code>signal(false)</code>, <code>{"<button toggle={bold}>"}</code>, "flips it"],
          [<code>signal("left")</code>, <code>{'<button toggle={align} value="left">'}</code>, "sets it to its value: one pressed of the group"],
          [<code>signal(["bold"])</code>, <code>{'<button toggle={marks} value="bold">'}</code>, "adds its value to the list, or takes it out"],
        ]}
      />

      <h2>Examples</h2>
      <h3>In a menu</h3>
      <p>
        A <code>toggle</code> in a <a href="/components/menu">menu</a> is a checkbox item: <code>role="menuitemcheckbox"</code> and{" "}
        <code>aria-checked</code> instead of <code>aria-pressed</code>, and choosing it leaves the menu open.
      </p>
      <Code>{`
        <div menu={view}>
          <button toggle={wrap}>Wrap lines</button>
        </div>
      `}</Code>

      <h2>Keyboard</h2>
      <Keys rows={[[["Enter", "Space"], "presses it, as its click does"]]} />
      <p>Each toggle is its own stop in the Tab order, as any button.</p>

      <h2>Accessibility</h2>
      <p>The demo at the top, as the page has it now:</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          <code>aria-pressed</code> says whether it is pressed; <code>type="button"</code>, so it never submits a form.
        </li>
        <li>
          Name a group with <code>role="group"</code> and <code>aria-label</code>: fk does not know which buttons you mean together.
        </li>
        <li>
          A button that only shows an icon needs a name: <code>aria-label</code>.
        </li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>[aria-pressed="true"]</code>, "pressed: a background alone does not show in forced colors (a contrast theme)"],
          [<code>[aria-pressed="false"]</code>, "not pressed"],
          [<code>[aria-checked="true"]</code>, "checked, in a menu"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes <code>aria-pressed</code> and <code>type="button"</code>: the right buttons look pressed before the script runs.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>toggle</code>, <code>{"<button>"}</code>, "a signal", "pressed while the signal holds its value (is true, without one); a click sets it"],
          [<code>value</code>, <code>{"<button>"}</code>, "any value", "what it stands for in a group or a list, compared with ===: its id, for an item that is loaded again"],
        ]}
      />
      <Cost bytes="904" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>A switch</b> or <b>a checkbox</b>: HTML has them (<a href="/components/platform">The platform's own</a>).
        </li>
        <li>
          <b>One stop in the Tab order</b> for a row of them, the arrows between: a <a href="/components/toolbar">toolbar</a>.
        </li>
      </ul>
    </ComponentPage>
  );
};
