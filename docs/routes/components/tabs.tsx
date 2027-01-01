// /components/tabs: tab and tabpanel (src/components/tabs.ts).
import { signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's tabs: tab on each button, tabpanel on each panel, tied by a value, the selected one in a signal your app owns.";

const CSS = `
  .settings {
    width: 100%;
    max-width: 26rem;
  }
  .settings ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .settings [role="tablist"] {
    display: flex;
    gap: 0.25rem;
    border-bottom: 1px solid var(--border);
  }
  .settings [role="tab"] {
    margin-bottom: -1px;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    background: none;
    color: var(--muted-fg);
  }
  .settings [role="tab"][aria-selected="true"] {
    color: var(--foreground);
    border-bottom-color: currentColor;
  }
  .settings [role="tab"]:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }
  .settings [role="tabpanel"] {
    margin: 0;
    padding: 1rem 0.25rem 0;
    color: var(--muted-fg);
    font-size: 0.9rem;
  }

  /* aria-orientation="vertical" on the list: beside its panels */
  .settings:has([aria-orientation="vertical"]) {
    display: grid;
    grid-template-columns: 8rem 1fr;
    gap: 1rem;
  }
  .settings [aria-orientation="vertical"] {
    flex-direction: column;
    border: 0;
    border-right: 1px solid var(--border);
  }
  .settings [aria-orientation="vertical"] [role="tab"] {
    justify-content: flex-start;
    margin: 0 -1px 0 0;
    border: 0;
    border-right: 2px solid transparent;
  }
  .settings [aria-orientation="vertical"] [aria-selected="true"] {
    border-right-color: currentColor;
  }

  /* the reader's own colors (a contrast theme) draw a transparent border as any other */
  @media (forced-colors: active) {
    .settings [role="tab"]:not([aria-selected="true"]) {
      border-color: Canvas;
    }
  }
`;

export default () => {
  const tab = signal("account");
  let demo: HTMLElement | undefined;
  const side = signal("general");
  const plan = signal("monthly");
  const step = signal("cart");
  const files = signal([
    { id: "app", name: "app.tsx", text: "export default () => <h1>Hello</h1>;" },
    { id: "style", name: "style.css", text: "h1 { color: tomato; }" },
  ]);
  const file = signal("app");
  let added = 0;
  const add = () => {
    const id = `new-${++added}`;
    files.value = [...files.value, { id, name: `new-${added}.ts`, text: "// a new file" }];
    file.value = id;
  };
  return (
    <ComponentPage slug="tabs" description={description}>
      <Look css={CSS} />
      <h1>Tabs</h1>
      <p class="lead">
        One panel shown at a time, chosen by its tab. <code>tab</code> on each button, <code>tabpanel</code> on each panel, the same{" "}
        <code>value</code> tying a tab to its panel. The signal holds the value of the tab selected: a click and the arrow keys set it, and
        so can your app.
      </p>
      <Demo state={`tab.value = ${JSON.stringify(tab.value)}`}>
        <div class="settings" ref={(el) => (demo = el)}>
          <div aria-label="Settings">
            <button tab={tab} value="account">Account</button>
            <button tab={tab} value="password">Password</button>
            <button tab={tab} value="billing">Billing</button>
          </div>
          <div tabpanel={tab} value="account">Your name, email and photo.</div>
          <div tabpanel={tab} value="password">Change it, and sign out everywhere else.</div>
          <div tabpanel={tab} value="billing">Your plan and its invoices.</div>
        </div>
      </Demo>
      <Code title="Settings.tsx">{`
        import { signal } from "fk";

        export const Settings = () => {
          const tab = signal("account");
          return (
            <div class="settings">
              <div aria-label="Settings">
                <button tab={tab} value="account">Account</button>
                <button tab={tab} value="password">Password</button>
                <button tab={tab} value="billing">Billing</button>
              </div>
              <div tabpanel={tab} value="account">Your name, email and photo.</div>
              <div tabpanel={tab} value="password">Change it, and sign out everywhere else.</div>
              <div tabpanel={tab} value="billing">Your plan and its invoices.</div>
            </div>
          );
        };
      `}</Code>
      <Code lang="css" title="settings.css">
        {CSS}
      </Code>
      <p>Every example on this page uses this CSS. fk gives none: the look is styled by the state ARIA already has.</p>

      <h2>Anatomy</h2>
      <Code>{`
        const tab = signal("a");               // the value of the tab selected

        <div aria-label="…">                    // the list: the element that holds the tabs
          <button tab={tab} value="a">A</button>
          <button tab={tab} value="b">B</button>
        </div>
        <section tabpanel={tab} value="a">…</section>
        <section tabpanel={tab} value="b">…</section>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>tab</code>
          </b>{" "}
          on a <code>{"<button>"}</code>: selected while the signal holds its <code>value</code>; a click sets it.
        </li>
        <li>
          <b>
            <code>tabpanel</code>
          </b>{" "}
          on any element: shown while its tab is selected, <code>hidden</code> otherwise. A link to what is in it (
          <code>href="#api-keys"</code>), or the page opened at that address, selects its tab.
        </li>
        <li>
          <b>
            <code>value</code>
          </b>{" "}
          ties a tab to its panel, and is what the signal holds: a name, an id, or the item itself while it is the same object. They are
          compared with <code>===</code>, and items loaded again are new objects: give their id, or no tab is selected once they come. It
          says what the tab stands for, never a position: a tab given another item (<code>{"value={p.item.id}"}</code> in a component) stands
          for that one from then on, and the signal stays as it was. One read from a signal in the element itself is a build error.
        </li>
        <li>
          <b>The list</b> is the element that holds all of a signal's tabs, given <code>role="tablist"</code>. Write the role yourself on
          another element, and that one is the list.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Chosen by your app</h3>
      <p>The signal is yours: set it from anywhere, and the tabs above follow. Read it to know which one is open.</p>
      <Demo state={`tab.value = ${JSON.stringify(tab.value)}`}>
        <button onClick={() => (tab.value = "billing")}>Open billing</button>
      </Demo>
      <Code>{`
        <button onClick={() => (tab.value = "billing")}>Open billing</button>
      `}</Code>

      <h3>Vertical</h3>
      <p>
        Write <code>aria-orientation="vertical"</code> on the list: <kbd>↑</kbd> and <kbd>↓</kbd> move between the tabs instead of{" "}
        <kbd>←</kbd> and <kbd>→</kbd>, and the CSS reads the same attribute.
      </p>
      <Demo state={`side.value = ${JSON.stringify(side.value)}`}>
        <div class="settings">
          <div aria-label="Preferences" aria-orientation="vertical">
            <button tab={side} value="general">General</button>
            <button tab={side} value="privacy">Privacy</button>
            <button tab={side} value="advanced">Advanced</button>
          </div>
          <div tabpanel={side} value="general">Language and region.</div>
          <div tabpanel={side} value="privacy">Who sees your profile.</div>
          <div tabpanel={side} value="advanced">Export your data.</div>
        </div>
      </Demo>
      <Code>{`
        <div aria-label="Preferences" aria-orientation="vertical">
          <button tab={side} value="general">General</button>
          …
        </div>
      `}</Code>

      <h3>A wrapper around each tab</h3>
      <p>
        A <code>{"<li>"}</code> around each tab is fine: the list is the <code>{"<ul>"}</code> that holds them all, and each{" "}
        <code>{"<li>"}</code> gets <code>role="none"</code>, so the list's children are its tabs as ARIA asks.
      </p>
      <Demo state={`plan.value = ${JSON.stringify(plan.value)}`}>
        <div class="settings">
          <ul aria-label="Plan">
            <li>
              <button tab={plan} value="monthly">Monthly</button>
            </li>
            <li>
              <button tab={plan} value="yearly">Yearly</button>
            </li>
          </ul>
          <p tabpanel={plan} value="monthly">$12 a month.</p>
          <p tabpanel={plan} value="yearly">$120 a year: two months free.</p>
        </div>
      </Demo>
      <Code>{`
        <ul aria-label="Plan">
          <li><button tab={plan} value="monthly">Monthly</button></li>
          <li><button tab={plan} value="yearly">Yearly</button></li>
        </ul>
      `}</Code>

      <h3>A tab disabled</h3>
      <p>
        <code>disabled</code> on the button, as HTML has it: it cannot be clicked, and the arrow keys skip it, as one that is <code>hidden</code>.
      </p>
      <Demo state={`step.value = ${JSON.stringify(step.value)}`}>
        <div class="settings">
          <div aria-label="Checkout">
            <button tab={step} value="cart">Cart</button>
            <button tab={step} value="shipping">Shipping</button>
            <button tab={step} value="payment" disabled>
              Payment
            </button>
          </div>
          <div tabpanel={step} value="cart">2 items.</div>
          <div tabpanel={step} value="shipping">Where to send them.</div>
          <div tabpanel={step} value="payment">Card details.</div>
        </div>
      </Demo>
      <Code>{`
        <button tab={step} value="payment" disabled>Payment</button>
      `}</Code>

      <h3>Tabs from data</h3>
      <p>
        A tab per item, its <code>value</code> the item's id. Tabs added later are tied to their panels and get the arrow keys as they
        come.
      </p>
      <Demo state={`file.value = ${JSON.stringify(file.value)}`}>
        <div class="settings">
          <div aria-label="Files">
            {files.value.map((f) => (
              <button tab={file} value={f.id}>{f.name}</button>
            ))}
          </div>
          {files.value.map((f) => (
            <pre tabpanel={file} value={f.id}>{f.text}</pre>
          ))}
          <p>
            <button onClick={add}>Add a file</button>
          </p>
        </div>
      </Demo>
      <Code>{`
        const files = signal([{ id: "app", name: "app.tsx", text: "…" }, …]);
        const file = signal("app");

        <div aria-label="Files">
          {files.value.map((f) => <button tab={file} value={f.id}>{f.name}</button>)}
        </div>
        {files.value.map((f) => <pre tabpanel={file} value={f.id}>{f.text}</pre>)}
      `}</Code>

      <h3>Given to your own component</h3>
      <p>
        A component that spreads its props on its button takes <code>tab</code> and <code>value</code> like the button itself.
      </p>
      <Code title="Tab.tsx">{`
        const Tab = (p: { children: Children; [prop: string]: unknown }) => <button class="tab" {...p} />;

        <Tab tab={tab} value="account">Account</Tab>
      `}</Code>

      <h2>Keyboard</h2>
      <p>
        One stop in the <kbd>Tab</kbd> order: the selected tab (the first one not disabled, while none is). The arrows select as they move.
      </p>
      <Keys
        rows={[
          [["→"], "the next tab, from the last back to the first (↓ in a vertical list)"],
          [["←"], "the tab before, from the first to the last (↑ in a vertical list)"],
          [["Home"], "the first tab"],
          [["End"], "the last tab"],
          [["Tab"], "into the selected panel's content, or past the tabs"],
        ]}
      />

      <h2>Accessibility</h2>
      <p>
        What the page has now, for the demo at the top: click its tabs or use the arrow keys, and watch <code>aria-selected</code>,{" "}
        <code>tabindex</code> and <code>hidden</code> follow the signal. The ids tie each tab to its panel.
      </p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          Name the list with <code>aria-label</code> (or <code>aria-labelledby</code>): a screen reader says it as the tabs are reached.
        </li>
        <li>
          <code>type="button"</code> unless you write one: a tab inside a form does not submit it.
        </li>
        <li>
          Each panel is in the Tab order (<code>tabindex="0"</code>), so <kbd>Tab</kbd> from its tab reaches it, even with nothing to
          focus in it; write your own <code>tabindex</code> and fk leaves it.
        </li>
        <li>
          A panel behind a condition: its tab names it only while it is in the page.
        </li>
      </ul>

      <h2>Styling</h2>
      <p>No class names of fk's: the state is in the attributes.</p>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>[role="tablist"]</code>, "the list"],
          [<code>[role="tab"]</code>, "each tab"],
          [<code>[aria-selected="true"]</code>, "the tab selected: a border transparent on the others shows on all in forced colors (a contrast theme)"],
          [<code>:disabled</code>, "a tab disabled"],
          [<code>[role="tabpanel"]</code>, "each panel; the others are hidden by HTML's hidden"],
          [<code>[aria-orientation="vertical"]</code>, "a list you made vertical"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes the same HTML: the list's role, the tab selected, the other panels <code>hidden</code> and the ids. Before the
        script runs, a screen reader finds the tabs, and the page shows the right panel. The arrow keys come with the script.
      </p>
      <p class="note">
        Tabs made from data (a <code>.map</code>, a <code>For</code>) are in a template of their own: the server writes each tab and
        panel, and the browser gives the list its role as the page hydrates.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>tab</code>, <code>{"<button>"}</code>, "a signal", "selected while the signal holds its value; a click and the arrows set it"],
          [<code>tabpanel</code>, "any element", "a signal", "shown while the signal holds its value"],
          [<code>value</code>, "both", "any value", "what the tab and its panel stand for, compared with ==="],
          [<code>aria-orientation</code>, "the list", <code>"vertical"</code>, "↑ ↓ instead of ← →"],
          [<code>data-activation</code>, "the list", <code>"manual"</code>, "the arrows move the focus only; Enter or Space selects (the APG's manual activation). On a tab, a build error says where it goes"],
          [<code>role="tablist"</code>, "any element", "", "that element is the list, instead of the one holding the tabs"],
        ]}
      />
      <Cost bytes="1,821" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>Tabs that close</b>: a button beside each tab, taking the item out of the signal's list, as in "Tabs from data".
        </li>
      </ul>
    </ComponentPage>
  );
};
