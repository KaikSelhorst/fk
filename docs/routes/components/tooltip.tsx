// /components/tooltip: tooltip and shows (src/components/tooltip.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's tooltip: tooltip on the tip, shows on what it describes, shown on hover after a wait and on keyboard focus.";

const CSS = `
  .tip {
    /* above what it describes, its anchor; under it where there is no room */
    position-area: top;
    position-try-fallbacks: flip-block;
    inset: auto;
    margin: 0 0 6px;
    padding: 0.3rem 0.55rem;
    border: 0;
    border-radius: 6px;
    background: var(--foreground);
    color: var(--background);
    font-size: 0.75rem;
    transition: opacity 120ms;
  }
  @starting-style {
    .tip:popover-open { opacity: 0; }
  }
  .toolbar {
    display: inline-flex;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    overflow: hidden;
  }
  .toolbar button {
    min-width: 2.4rem;
    border: 0;
    border-radius: 0;
  }
  .toolbar button + button {
    border-left: 1px solid var(--border-strong);
  }
`;

export default () => {
  const tip = signal<string | null>(null);
  let demo: HTMLElement | undefined;
  const hint = signal(false);
  return (
    <ComponentPage slug="tooltip" description={description}>
      <Look css={CSS} />
      <h1>Tooltip</h1>
      <p class="lead">
        A short hint for what the pointer or the keyboard is on. <code>tooltip</code> on the tip, <code>shows</code> on what it
        describes, the same signal and <code>value</code> tying them. Hover one button, then the next: the second shows at once.
      </p>
      <Demo state={`tip.value = ${JSON.stringify(tip.value)}`}>
        <div ref={(el) => (demo = el)}>
          <div class="toolbar">
            <button shows={tip} value="bold" aria-label="Bold">
              <b>B</b>
            </button>
            <button shows={tip} value="italic" aria-label="Italic">
              <i>I</i>
            </button>
            <button shows={tip} value="link" aria-label="Link">
              🔗
            </button>
          </div>
          <span class="tip" tooltip={tip} value="bold">Bold (Ctrl+B)</span>
          <span class="tip" tooltip={tip} value="italic">Italic (Ctrl+I)</span>
          <span class="tip" tooltip={tip} value="link">Insert a link (Ctrl+K)</span>
        </div>
      </Demo>
      <Code title="Toolbar.tsx">{`
        import { signal } from "fk";

        export const Toolbar = () => {
          const tip = signal<string | null>(null);
          return (
            <>
              <div class="toolbar">
                <button shows={tip} value="bold" aria-label="Bold"><b>B</b></button>
                <button shows={tip} value="italic" aria-label="Italic"><i>I</i></button>
                <button shows={tip} value="link" aria-label="Link">🔗</button>
              </div>
              <span class="tip" tooltip={tip} value="bold">Bold (Ctrl+B)</span>
              <span class="tip" tooltip={tip} value="italic">Italic (Ctrl+I)</span>
              <span class="tip" tooltip={tip} value="link">Insert a link (Ctrl+K)</span>
            </>
          );
        };
      `}</Code>
      <Code lang="css" title="tooltip.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const tip = signal(false);

        <button shows={tip}>…</button>          // hovered or focused: shows the tip
        <span tooltip={tip}>…</span>            // the tip: a hint popover
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>tooltip</code>
          </b>{" "}
          on any element: a hint popover shown while its signal holds its value.
        </li>
        <li>
          <b>
            <code>shows</code>
          </b>{" "}
          on what it describes (a button, a link, an input): its hover and its keyboard focus set the signal, and it is described by the
          tip.
        </li>
        <li>
          <b>One signal for a toolbar</b>: each pair names its <code>value</code>, so one tip is shown at a time.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>One tip</h3>
      <p>Without a value, the signal is a boolean.</p>
      <Demo state={`hint.value = ${hint.value}`}>
        <div>
          <button shows={hint}>Publish</button>
          <span class="tip" tooltip={hint}>Everyone with the link can see it</span>
        </div>
      </Demo>
      <Code>{`
        const hint = signal(false);

        <button shows={hint}>Publish</button>
        <span class="tip" tooltip={hint}>Everyone with the link can see it</span>
      `}</Code>

      <h2>When it shows</h2>
      <Ref
        head={["What", "The tip"]}
        rows={[
          ["The pointer (a mouse, a pen) on what it describes", "shown after 600 ms (its data-delay)"],
          ["Then on another of the same kind, within 300 ms", "shown at once (no wait from one tip to the next)"],
          ["The pointer leaves", "hidden after 100 ms: time to move onto the tip, which keeps it. With the keyboard's focus on the element, it stays"],
          ["The keyboard's focus on it", "shown at once; hidden as the focus leaves"],
          ["A click (a pointer down)", "hidden; the focus it gives, to a text field or to what it opens, shows none"],
          ["A touch", "never shown: a tip is no place for what a touch screen must reach"],
        ]}
      />

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["Tab"], "onto what it describes: the tip shows; away: it hides"],
          [["Esc"], "hides the tip, wherever the focus is"],
        ]}
      />

      <h2>Accessibility</h2>
      <p>The toolbar at the top, as the page has it now: hover or focus a button and watch its tip.</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          <code>role="tooltip"</code> on the tip, and <code>aria-describedby</code> on what it describes: a screen reader says the tip
          after the name. One you write (a field's error) stays, and is said first.
        </li>
        <li>
          <code>popover="hint"</code>: showing a tip leaves an open menu or popover open.
        </li>
        <li>A tip holds text: nothing in it takes the focus or a click.</li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>[role="tooltip"]</code>, "the tip"],
          [<code>:popover-open</code>, "while it is shown"],
          [<code>@starting-style</code>, "where it comes in from"],
          [<code>position-area</code>, "where it goes around what it describes (the anchor fk gives it as it shows)"],
          [<code>position-try-fallbacks</code>, "where it goes when there is no room there: without it, the browser moves it over what it describes, and it takes the clicks"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes <code>role="tooltip"</code> and <code>popover="hint"</code>: hidden before the script runs.{" "}
        <code>aria-describedby</code> comes as the page hydrates.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>tooltip</code>, "any element", "a signal", "a tip, shown while the signal holds its value (is truthy, without one)"],
          [<code>shows</code>, "any element", "a signal", "its hover and keyboard focus show the tip of the same value, which describes it. One tip may be of several: it is shown at the one hovered or focused last"],
          [<code>value</code>, "both", "any value", "which tip, of several on one signal. A field's (an input's, a select's, a textarea's, a button's with a name) stays its own: its tip has a signal to itself"],
          [<code>data-delay</code>, "the tip", "ms (600)", "its wait on hover. On the shows element, or not a number, a build error says what to write"],
        ]}
      />
      <Cost bytes="1,225" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>Other waits</b> than the hover's: the next tip at once (300 ms after one closed) and the pointer's way to the tip (100 ms) are
          fixed.
        </li>
        <li>
          <b>A value of the tip's alone</b>: a button that toggles, opens or closes something has one <code>value</code> for both. Where the
          other signal is a boolean, give the tip a signal of its own and no value: <code>{"<button toggle={bold} shows={boldTip}>"}</code>.
          <code>fk dev</code> warns where the two share one.
        </li>
        <li>
          <b>A tip on a disabled button</b>: a disabled button gets no hover or focus; describe it with text beside it.
        </li>
      </ul>
    </ComponentPage>
  );
};
