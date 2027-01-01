// /components/popover: popover={signal} and its buttons (src/components/popup.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's popover: popover given a signal, open while it holds its value, under its button, closed by a click outside or Esc.";

const CSS = `
  .popover {
    /* under its button, which is its anchor; on another side where there is no room */
    position-area: self-block-end span-self-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
    inset: auto;
    margin: 6px 0 0;
    max-width: 17rem;
    padding: 0.85rem 1rem;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--background);
    color: var(--muted-fg);
    font-size: 0.85rem;
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.18);
    transition: opacity 150ms, translate 150ms;
  }
  @starting-style {
    .popover:popover-open { opacity: 0; translate: 0 -4px; }
  }
  .popover[data-closing] {
    opacity: 0;
    translate: 0 -4px;
  }
  .popover footer {
    margin-top: 0.75rem;
  }
`;

export default () => {
  const info = signal(false);
  let demo: HTMLElement | undefined;
  const help = signal<string | null>(null);
  return (
    <ComponentPage slug="popover" description={description}>
      <Look css={CSS} />
      <h1>Popover</h1>
      <p class="lead">
        Content over the page, next to what opened it: the page stays usable. <code>popover</code> given a signal, <code>opens</code> on
        its button. A click anywhere else and <kbd>Esc</kbd> close it, and the signal follows every way it opens and closes.
      </p>
      <Demo state={`info.value = ${info.value}`}>
        <div ref={(el) => (demo = el)}>
          <button opens={info}>What is this?</button>
          <div class="popover" popover={info}>
            A popover: in the top layer, under its button, closed by a click anywhere else or Esc.
          </div>
        </div>
      </Demo>
      <Code title="Info.tsx">{`
        import { signal } from "fk";

        export const Info = () => {
          const info = signal(false);
          return (
            <>
              <button opens={info}>What is this?</button>
              <div class="popover" popover={info}>
                A popover: in the top layer, under its button, closed by a click anywhere else or Esc.
              </div>
            </>
          );
        };
      `}</Code>
      <Code lang="css" title="popover.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const open = signal(false);

        <button opens={open}>…</button>      // opens it, and closes it again
        <div popover={open}>…</div>          // open while the signal is on
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>popover</code>
          </b>{" "}
          given a signal, on any element: <code>showPopover()</code> while the signal is on. Given a string, it is HTML's attribute, untouched.
        </li>
        <li>
          <b>
            <code>opens</code>
          </b>{" "}
          on its button makes the button the platform's own invoker: a click opens it, the next closes it, and the button is its anchor
          for CSS.
        </li>
        <li>
          <b>The signal</b> is a boolean, or any value with <code>value</code> on the popover and its button.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Several on one signal</h3>
      <p>
        Each names its <code>value</code>: opening one closes the other, and the signal says which is open.
      </p>
      <Demo state={`help.value = ${JSON.stringify(help.value)}`}>
        <div>
          <button opens={help} value="price">Price ⓘ</button> <button opens={help} value="delivery">Delivery ⓘ</button>
          <div class="popover" popover={help} value="price">
            Taxes included.
          </div>
          <div class="popover" popover={help} value="delivery">
            Two days, free over $50.
          </div>
        </div>
      </Demo>
      <Code>{`
        const help = signal<string | null>(null);

        <button opens={help} value="price">Price ⓘ</button>
        <button opens={help} value="delivery">Delivery ⓘ</button>
        <div popover={help} value="price">Taxes included.</div>
        <div popover={help} value="delivery">Two days, free over $50.</div>
      `}</Code>

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["Enter", "Space"], "on its button: opens it, or closes it"],
          [["Esc"], "closes it, and the focus goes back to its button if it was inside"],
          [["Tab"], "from its button into it, as if it came right after the button"],
        ]}
      />

      <h2>Accessibility</h2>
      <p>The demo at the top, as the page has it now:</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          The button tells a screen reader whether it is open (<code>aria-expanded</code>, the platform's, from the invoker it is).
        </li>
        <li>
          A popover of actions is a <a href="/components/menu">menu</a>; a hint is a <a href="/components/tooltip">tooltip</a>.
        </li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>:popover-open</code>, "while it is open"],
          [<code>@starting-style</code>, "where it comes in from"],
          [<code>[data-closing]</code>, "while its exit plays: fk waits for the animations it starts, then hides it (pointer-events: none on it lets a click go through to the page)"],
          [<code>position-area</code>, "where it goes around its button (CSS anchor positioning)"],
          [<code>position-try-fallbacks</code>, "where it goes when there is no room there: without it, the browser moves it over its button"],
        ]}
      />
      <p class="note">
        Anchor positioning is in Chrome, Edge and Safari 26; elsewhere a popover shows where the rest of its CSS puts it (the center of
        the page, by default).
      </p>

      <h2>On the server</h2>
      <p>
        The server writes <code>popover</code>, so it is hidden before the script runs; one whose signal is on opens as the page hydrates.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>popover</code>, "any element", "a signal, or HTML's string", "open while the signal holds its value (is truthy, without one)"],
          [<code>opens</code>, <code>{"<button>"}</code>, "a signal", "opens it, or closes it: the platform's invoker"],
          [<code>closes</code>, <code>{"<button>"}</code>, "a signal", "closes it"],
          [<code>value</code>, "all three", "any value", "which popover, of several on one signal"],
          [<code>enter</code>, "the popover", "a function of the element", "animates it each time it opens"],
          [<code>leave</code>, "the popover", "a function of the element", "animates it as it closes (its buttons, Esc, a click outside, its signal set off); what it returns is waited for"],
          [<code>data-popover</code>, "the popover", <code>"manual"</code>, "HTML's popover=\"manual\" (popover holds the signal): a click outside and Esc leave it open, and another popover opening does not close it. Any other value, or on an element with no signal, a build error says what to write"],
        ]}
      />
      <Cost bytes="2,121" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>Opened from your code, under its button</b>: set the signal and it opens, but the anchor is the button only when the button
          opened it; place it with its CSS otherwise.
        </li>
        <li>
          <b>Its exit when another popover opening closes it</b>: hidden at once, as the browser does it; shown again for its exit, it
          would close the other.
        </li>
      </ul>
    </ComponentPage>
  );
};
