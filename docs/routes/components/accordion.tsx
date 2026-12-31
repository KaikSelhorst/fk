// /components/accordion: open={signal} on a <details> (src/components/details.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's accordion: open given a signal on the platform's <details>, one section open at a time, or any, the open ones in your signal.";

const CSS = `
  .faq {
    width: 100%;
    max-width: 24rem;
  }
  .faq details {
    padding: 0.6rem 0;
    border-bottom: 1px solid var(--border);
    font-size: 0.9rem;
  }
  .faq summary {
    cursor: pointer;
    font-weight: 500;
  }
  .faq details[open] summary {
    color: var(--foreground);
  }
  .faq p {
    margin: 0.45rem 0 0;
    color: var(--muted-fg);
  }
`;

export default () => {
  const faq = signal<string | null>("shipping");
  let demo: HTMLElement | undefined;
  const many = signal<string[]>(["shipping"]);
  const more = signal(false);
  return (
    <ComponentPage slug="accordion" description={description}>
      <Look css={CSS} />
      <h1>Accordion</h1>
      <p class="lead">
        Sections that open and close: HTML's <code>{"<details>"}</code>. Give its <code>open</code> a signal, and the signal says which
        sections are open: one value, one section at a time; a list, any of them.
      </p>
      <Demo state={`faq.value = ${JSON.stringify(faq.value)}`}>
        <div class="faq" ref={(el) => (demo = el)}>
          <details open={faq} value="shipping">
            <summary>Shipping</summary>
            <p>Ships in 2 days. Free over $50.</p>
          </details>
          <details open={faq} value="returns">
            <summary>Returns</summary>
            <p>Within 30 days, in the box it came in.</p>
          </details>
          <details open={faq} value="warranty">
            <summary>Warranty</summary>
            <p>Two years, parts and labour.</p>
          </details>
        </div>
      </Demo>
      <Code title="Faq.tsx">{`
        import { signal } from "fk";

        export const Faq = () => {
          const faq = signal<string | null>("shipping");
          return (
            <div class="faq">
              <details open={faq} value="shipping">
                <summary>Shipping</summary>
                <p>Ships in 2 days. Free over $50.</p>
              </details>
              <details open={faq} value="returns">
                <summary>Returns</summary>
                <p>Within 30 days, in the box it came in.</p>
              </details>
              <details open={faq} value="warranty">
                <summary>Warranty</summary>
                <p>Two years, parts and labour.</p>
              </details>
            </div>
          );
        };
      `}</Code>
      <Code lang="css" title="faq.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const open = signal<string | null>("a");   // the section open (a list: those open)

        <details open={open} value="a">
          <summary>A</summary>                     // its click opens or closes it, and sets the signal
          …
        </details>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>open</code>
          </b>{" "}
          given a signal: open while the signal holds its <code>value</code>. Given anything else, it is HTML's attribute.
        </li>
        <li>
          <b>The signal</b>: one value (or <code>null</code>), one section open; a list, any; a boolean, without <code>value</code>, for a
          single section.
        </li>
        <li>
          <b>The summary</b> is HTML's: its click, <kbd>Enter</kbd> and <kbd>Space</kbd> open and close it; fk sets the signal to follow.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Any open</h3>
      <p>A signal holding a list: each section adds or removes its value.</p>
      <Demo state={`many.value = ${JSON.stringify(many.value)}`}>
        <div class="faq">
          <details open={many} value="shipping">
            <summary>Shipping</summary>
            <p>Ships in 2 days.</p>
          </details>
          <details open={many} value="returns">
            <summary>Returns</summary>
            <p>Within 30 days.</p>
          </details>
        </div>
      </Demo>
      <Code>{`
        const many = signal<string[]>(["shipping"]);

        <details open={many} value="shipping">…</details>
        <details open={many} value="returns">…</details>
      `}</Code>

      <h3>Opened by your app</h3>
      <p>Set the signal: the section opens, the one before closes.</p>
      <Demo state={`faq.value = ${JSON.stringify(faq.value)}`}>
        <button onClick={() => (faq.value = "warranty")}>How long is the warranty?</button>
      </Demo>
      <Code>{`
        <button onClick={() => (faq.value = "warranty")}>How long is the warranty?</button>
      `}</Code>

      <h3>One section</h3>
      <Demo state={`more.value = ${more.value}`}>
        <div class="faq">
          <details open={more}>
            <summary>Show more</summary>
            <p>The rest of the text.</p>
          </details>
        </div>
      </Demo>
      <Code>{`
        const more = signal(false);

        <details open={more}>…</details>
      `}</Code>

      <h3>A section of your own</h3>
      <p>
        Its summary, its icon and its classes written once: <code>open</code> and <code>value</code> given to the component go to the{" "}
        <code>{"<details>"}</code> it spreads its props on.
      </p>
      <Code>{`
        const Section = ({ title, children, ...props }: Props) => (
          <details class="card" {...props}>
            <summary>{title}</summary>
            {children}
          </details>
        );

        <Section title="Shipping" open={faq} value="shipping">…</Section>
        <Section title="Returns" open={faq} value="returns">…</Section>
      `}</Code>

      <h3>Without a signal</h3>
      <p class="note">
        If your app never reads which section is open, HTML does one-at-a-time alone: the same <code>name</code> on each{" "}
        <code>{"<details>"}</code>. No fk, no script.
      </p>

      <h2>Keyboard</h2>
      <Keys
        rows={[
          [["Enter", "Space"], "on a summary: opens or closes its section"],
          [["Tab"], "from summary to summary, and into an open section's content"],
        ]}
      />

      <h2>Accessibility</h2>
      <p>The demo at the top, as the page has it now:</p>
      <LiveHtml of={() => demo} />
      <p>
        All of it is HTML's: a summary is a button that says whether its section is expanded. fk only keeps <code>open</code> and the
        signal in step.
      </p>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>details[open]</code>, "a section open"],
          [<code>summary</code>, "its heading"],
          [<code>summary::marker</code>, "the triangle (list-style: none on the summary removes it)"],
          [<code>::details-content</code>, "the content, to animate its height where the browser has it"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes <code>open</code> on the sections the signal holds: the right ones are open before the script runs, and the
        summaries work without it. One opened or closed meanwhile stays so, and the signal follows.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>open</code>, <code>{"<details>"}</code>, "a signal, or HTML's value", "open while the signal holds its value (a list: has it)"],
          [<code>value</code>, <code>{"<details>"}</code>, "any value, read once", "which section, compared with ==="],
        ]}
      />
      <Cost bytes="399" />
    </ComponentPage>
  );
};
