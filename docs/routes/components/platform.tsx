// /components/platform: what HTML already has, and so is no component of fk's.
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Demo, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "What HTML already has is no component of fk's: a checkbox, a switch, radios, a select, a slider, progress and a form's checks.";

const CSS = `
  .native {
    display: grid;
    gap: 0.8rem;
    width: 100%;
    max-width: 20rem;
    font-size: 0.875rem;
  }
  .native label {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .native :is(progress, meter, input[type="range"]) {
    flex: 1;
  }
  .native input:user-invalid {
    outline: 2px solid var(--error);
  }
`;

export default () => (
  <ComponentPage slug="platform" description={description}>
    <Look css={CSS} />
    <h1>The platform's own</h1>
    <p class="lead">
      What HTML already does is no component of fk's: write the element, style it, and read and set it as any input. A signal follows
      it with <code>onInput</code> and <code>value</code> (or <code>checked</code>), as in <a href="/docs/forms">Forms</a>.
    </p>
    <Demo>
      <form class="native" onSubmit={(e) => e.preventDefault()}>
        <label>
          <input type="checkbox" checked /> Checkbox
        </label>
        <label>
          <input type="checkbox" role="switch" /> Switch
        </label>
        <label>
          <input type="radio" name="size" checked /> Small <input type="radio" name="size" /> Large
        </label>
        <label>
          Range <input type="range" />
        </label>
        <label>
          Select
          <select>
            <option>Small</option>
            <option>Medium</option>
            <option>Large</option>
          </select>
        </label>
        <label>
          Progress <progress value={0.6} />
        </label>
        <label>
          Email <input type="email" required placeholder="you@example.com" />
        </label>
      </form>
    </Demo>
    <Code lang="css" title="native.css">
      {CSS}
    </Code>

    <h2>What to write</h2>
    <Ref
      head={["For", "Write"]}
      rows={[
        ["A checkbox, radios", <><code>{'<input type="checkbox">'}</code>, <code>{'<input type="radio" name>'}</code>: the arrows between radios are the browser's</>],
        ["A switch", <code>{'<input type="checkbox" role="switch">'}</code>],
        ["A select", <><code>{"<select>"}</code>; <code>appearance: base-select</code> styles all of it where the browser has it</>],
        ["A slider, a number, a password, a one-time code", <><code>type="range"</code>, <code>"number"</code>, <code>"password"</code>, <code>autocomplete="one-time-code"</code></>],
        ["Progress, a meter, a separator", <><code>{"<progress>"}</code>, <code>{"<meter>"}</code>, <code>{"<hr>"}</code></>],
        ["A form's fields and checks", <><code>{"<label>"}</code>, <code>{"<fieldset>"}</code>, <code>required</code>, <code>:user-invalid</code></>],
        ["Sections one at a time, state unread", <>the same <code>name</code> on each <code>{"<details>"}</code></>],
        ["An alert dialog, a drawer", <><a href="/components/dialog">Dialog</a> with <code>role="alertdialog"</code>, or with a drawer's CSS</>],
      ]}
    />

    <h2>Following one with a signal</h2>
    <Code>{`
      const dark = signal(false);

      <label>
        <input type="checkbox" role="switch" checked={dark.value} onInput={(e) => (dark.value = e.currentTarget.checked)} />
        Dark mode
      </label>
    `}</Code>
  </ComponentPage>
);
