// /components/toast: toast, its time and its dismiss button (src/components/toast.ts).
import { For, signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's toast: messages in a signal's list, each gone after its data-duration, read out by a screen reader, held while hovered.";

const CSS = `
  .toasts {
    position: fixed;
    right: 1rem;
    bottom: 1rem;
    z-index: 20;
    display: grid;
    gap: 0.5rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .toasts li {
    display: flex;
    gap: 0.75rem;
    align-items: center;
    justify-content: space-between;
    min-width: 15rem;
    padding: 0.7rem 0.9rem;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--background);
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.18);
    font-size: 0.875rem;
    transition: opacity 200ms, translate 200ms;
  }
  /* in, and out: leave on the element keeps it while this plays */
  @starting-style {
    .toasts li { opacity: 0; translate: 0 8px; }
  }
  .toasts li[data-leaving] {
    opacity: 0;
    translate: 8px 0;
  }
  .toasts li button {
    padding: 0.2rem 0.5rem;
    border: 0;
    background: none;
    color: var(--muted-fg);
  }
`;

type Toast = { text: string; duration?: number; undo?: boolean };

export default () => {
  const toasts = signal<Toast[]>([]);
  let saves = 0;
  const push = (t: Toast) => (toasts.value = [...toasts.value, t]);
  const shown = () => (toasts.value.length === 0 ? "[]" : `[${toasts.value.map((t) => JSON.stringify(t.text)).join(", ")}]`);
  return (
    <ComponentPage slug="toast" description={description}>
      <Look css={CSS} />
      <h1>Toast</h1>
      <p class="lead">
        Short messages that go after a while: "Saved", "You are offline". <code>toast</code> on each message, its signal a list: a toast
        is shown while the list has it, and taken out of the list once its time ends. Hover one, and they all wait.
      </p>
      <Demo state={`toasts.value = ${shown()}`}>
        <div>
          <button onClick={() => push({ text: `Saved (${++saves})`, duration: 4000 })}>Save</button>{" "}
          <button onClick={() => push({ text: "Message deleted", duration: 6000, undo: true })}>Delete</button>{" "}
          <button onClick={() => push({ text: "You are offline", duration: 0 })}>Go offline</button>
          <ol class="toasts">
            <For each={toasts.value}>
              {(t) => (
                <li toast={toasts} value={t} data-duration={t.duration} leave>
                  {t.text}
                  <span>
                    {t.undo && <button closes={toasts} value={t}>Undo</button>}
                    <button closes={toasts} value={t} aria-label="Dismiss">✕</button>
                  </span>
                </li>
              )}
            </For>
          </ol>
        </div>
      </Demo>
      <Code title="Toasts.tsx">{`
        import { For, signal } from "fk";

        type Toast = { text: string; duration?: number };
        export const toasts = signal<Toast[]>([]);

        // anywhere in your app
        export const toast = (text: string, duration = 4000) => (toasts.value = [...toasts.value, { text, duration }]);

        // once, in your layout
        export const Toasts = () => (
          <ol class="toasts">
            <For each={toasts.value}>
              {(t) => (
                <li toast={toasts} value={t} data-duration={t.duration} leave>
                  {t.text}
                  <button closes={toasts} value={t} aria-label="Dismiss">✕</button>
                </li>
              )}
            </For>
          </ol>
        );
      `}</Code>
      <Code lang="css" title="toasts.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const toasts = signal<Toast[]>([]);    // the messages shown

        <li toast={toasts} value={t} data-duration={4000} leave>   // out of the list after 4 s
          {t.text}
          <button closes={toasts} value={t}>✕</button>              // out of the list now
        </li>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>toast</code>
          </b>{" "}
          on any element: once its time ends, its <code>value</code> leaves the signal's list, and the list's row goes.
        </li>
        <li>
          <b>
            <code>data-duration</code>
          </b>{" "}
          is its time in ms: 5000 when there is none; <code>0</code> (or <code>Infinity</code>) stays until closed.
        </li>
        <li>
          <b>
            <code>closes</code>
          </b>{" "}
          with the same <code>value</code> on a button in it takes it out at once.
        </li>
        <li>
          <b>
            <code>leave</code>
          </b>{" "}
          on it keeps it in the page while its exit plays (<a href="/docs/animations">Animations</a>).
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Messages as strings</h3>
      <p>
        The value is whatever the toast stands for: a list of strings works too. Two equal strings are one message: "Saved" said again
        starts its time again, and the two go together. For each to have its own time and its own button, an object per message, as above.
      </p>
      <Code>{`
        const messages = signal<string[]>([]);

        {messages.value.map((m) => <p toast={messages} value={m}>{m}</p>)}
      `}</Code>

      <h3>Until closed</h3>
      <p>
        <code>data-duration={"{0}"}</code>: an error to act on, a state that lasts (offline) stays until its button or your app takes it
        out.
      </p>
      <Code>{`
        <li toast={toasts} value={t} data-duration={0}>
          You are offline
          <button closes={toasts} value={t}>✕</button>
        </li>
      `}</Code>

      <h3>While something goes on</h3>
      <p>
        One toast for both: once its <code>data-duration</code> changes, its time starts, and its new text is read out.
      </p>
      <Code>{`
        {upload.value && (
          <p toast={upload} data-duration={done.value ? 3000 : 0}>{done.value ? "Uploaded" : "Uploading…"}</p>
        )}
      `}</Code>

      <h3>With an action</h3>
      <p>
        A button that does something and closes the toast: its <code>onClick</code> runs, and <code>closes</code> takes the toast out. Its
        text is not read out with the message.
      </p>
      <Code>{`
        <li toast={toasts} value={t} data-duration={6000}>
          Message deleted
          <button onClick={() => restore(t.id)} closes={toasts} value={t}>Undo</button>
        </li>
      `}</Code>

      <h2>Its time</h2>
      <Ref
        head={["While", "The time"]}
        rows={[
          ["the pointer is on any toast of the signal", "waits, for all of them: the stack holds still"],
          ["the focus is in any of them (its button)", "waits, for all of them"],
          ["the page is hidden (another tab)", "waits"],
          ["otherwise", <>runs; at its end the value leaves the list</>],
        ]}
      />

      <h2>Accessibility</h2>
      <ul class="points">
        <li>
          Each toast is read out by a screen reader: its text goes into a live region (<code>role="status"</code>) fk puts in the page
          once, before the first toast, as a live region must be. Its buttons are left out, and what is hidden
          (<code>aria-hidden="true"</code>, <code>hidden</code>); an image is its <code>alt</code>. With a modal dialog open, which makes
          the page around it inert, the region is in the dialog.
        </li>
        <li>
          A toast whose text changes is read again once the text stays for a second or so: "Uploading…", then "Uploaded", not each step of
          a percentage.
        </li>
        <li>Toasts that come together are each read, one after the other.</li>
        <li>
          A toast is not focused: the reader is not taken from what they were doing. Its buttons are in the Tab order where the list is.
        </li>
        <li>
          Anything a toast says that must be acted on should also be reachable elsewhere: a toast goes.
        </li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>@starting-style</code>, "where a toast comes in from"],
          [<code>[data-leaving]</code>, <>while its exit plays (with <code>leave</code> on it)</>],
          [<code>position: fixed</code>, "the list's place: a corner, the top; yours to choose"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        Toasts in the signal as the page renders are written like any element; their time starts in the browser, as the page hydrates.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>toast</code>, "any element", "a signal (a list)", "takes its value out of the list once its time ends"],
          [<code>value</code>, "the toast and its buttons", "any value", "what the toast stands for: the item, a string"],
          [<code>data-duration</code>, "the toast", "ms", "its time: 5000 without; 0 or Infinity, until closed"],
          [<code>closes</code>, "a button in it", "the same signal", "takes it out now"],
        ]}
      />
      <Cost bytes="1,040" />
    </ComponentPage>
  );
};
