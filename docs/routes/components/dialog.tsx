// /components/dialog: modal, opens and closes (src/components/popup.ts).
import { memo, signal } from "fk";
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { ComponentPage, Cost, Demo, Keys, LiveHtml, Look, Ref } from "../../pages/ui";

export const paths = prerender();

const description = "fk's dialog: modal on a <dialog>, opens and closes on its buttons, open while a signal your app owns holds its value.";

const CSS = `
  .dialog {
    width: min(26rem, calc(100vw - 2rem));
    padding: 1.5rem;
    border: 1px solid var(--border);
    border-radius: 14px;
    background: var(--background);
    color: var(--foreground);
    box-shadow: 0 20px 60px rgb(0 0 0 / 0.25);
    transition: opacity 200ms, translate 200ms;
  }
  .dialog::backdrop {
    background: rgb(0 0 0 / 0.45);
    transition: opacity 200ms;
  }
  /* in: from these, as it opens */
  @starting-style {
    .dialog[open], .dialog[open]::backdrop { opacity: 0; }
    .dialog[open] { translate: 0 12px; }
  }
  /* out: fk waits for these before it closes the dialog */
  .dialog[data-closing], .dialog[data-closing]::backdrop {
    opacity: 0;
  }
  .dialog[data-closing] {
    translate: 0 12px;
  }
  .dialog h3 {
    margin: 0 0 0.25rem;
  }
  .dialog p {
    margin: 0 0 1rem;
    color: var(--muted-fg);
    font-size: 0.9rem;
  }
  .dialog label {
    display: grid;
    gap: 0.3rem;
    font-size: 0.85rem;
  }
  .dialog input {
    padding: 0.45rem 0.6rem;
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    background: var(--background);
    color: inherit;
    font: inherit;
  }
  .dialog footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
    margin-top: 1.25rem;
  }

  /* animated in JavaScript (enter, leave): no transition of its own; its backdrop still fades in CSS */
  .dialog.js, .dialog.js[data-closing] {
    transition: none;
    opacity: 1;
    translate: none;
  }

  /* a drawer: the same dialog, at the side */
  .dialog.drawer {
    width: min(20rem, 85vw);
    height: 100vh;
    max-height: none;
    margin: 0 0 0 auto;
    border-radius: 0;
  }
  @starting-style {
    .dialog.drawer[open] { translate: 100% 0; }
  }
  .dialog.drawer[data-closing] {
    translate: 100% 0;
  }
`;

/** In: from smaller, past its size and back. Any library's call works the same (anime.js's animate(el, …), GSAP's). */
const pop = (el: Element) => el.animate([{ opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1 }], { duration: 320, easing: "cubic-bezier(.3,1.5,.6,1)" });
/** Out: fk waits for the Animation it returns, then closes the dialog. */
const drop = (el: Element) => el.animate([{ opacity: 1 }, { opacity: 0, scale: 0.92, translate: "0 12px" }], { duration: 200, easing: "ease-in" });

const PEOPLE = [
  { id: 1, name: "Ada Lovelace", born: 1815 },
  { id: 2, name: "Alan Turing", born: 1912 },
  { id: 3, name: "Grace Hopper", born: 1906 },
];

export default () => {
  const editing = signal(false);
  const name = signal("Ada Lovelace");
  let demo: HTMLElement | undefined;
  const which = signal<"profile" | "delete" | null>(null);
  const person = signal<(typeof PEOPLE)[number] | null>(null);
  const shown = memo<(typeof PEOPLE)[number] | null>((last) => person.value ?? last ?? null);
  const leaving = signal(false);
  const menu = signal(false);
  const moving = signal(false);
  return (
    <ComponentPage slug="dialog" description={description}>
      <Look css={CSS} />
      <h1>Dialog</h1>
      <p class="lead">
        A modal <code>{"<dialog>"}</code>: over the page, the page behind it out of reach. <code>modal</code> on the dialog,{" "}
        <code>opens</code> and <code>closes</code> on its buttons. It is open while its signal is on; its buttons, <kbd>Esc</kbd> and a
        click outside set the signal, and so can your app.
      </p>
      <Demo state={`editing.value = ${editing.value}`}>
        <div ref={(el) => (demo = el)}>
          <button opens={editing}>Edit profile</button>
          <dialog class="dialog" modal={editing}>
            <h3>Edit profile</h3>
            <p>Esc, a click outside or Cancel close it; the focus goes back to its button.</p>
            <label>
              Name
              <input type="text" value={name.value} onInput={(e) => (name.value = e.currentTarget.value)} />
            </label>
            <footer>
              <button closes={editing}>Cancel</button>
              <button closes={editing}>Save</button>
            </footer>
          </dialog>
        </div>
      </Demo>
      <Code title="EditProfile.tsx">{`
        import { signal } from "fk";

        export const EditProfile = () => {
          const editing = signal(false);
          return (
            <>
              <button opens={editing}>Edit profile</button>
              <dialog class="dialog" modal={editing}>
                <h3>Edit profile</h3>
                <p>Esc, a click outside or Cancel close it; the focus goes back to its button.</p>
                <label>
                  Name
                  <input type="text" />
                </label>
                <footer>
                  <button closes={editing}>Cancel</button>
                  <button closes={editing}>Save</button>
                </footer>
              </dialog>
            </>
          );
        };
      `}</Code>
      <Code lang="css" title="dialog.css">
        {CSS}
      </Code>

      <h2>Anatomy</h2>
      <Code>{`
        const open = signal(false);             // on: the dialog is open

        <button opens={open}>…</button>          // sets it on
        <dialog modal={open}>
          <h3>…</h3>                             // names the dialog
          …
          <button closes={open}>…</button>       // sets it off
        </dialog>
      `}</Code>
      <ul class="points">
        <li>
          <b>
            <code>modal</code>
          </b>{" "}
          on a <code>{"<dialog>"}</code>: <code>showModal()</code> while its signal is on, closed (after its exit) once it is off.
        </li>
        <li>
          <b>
            <code>opens</code>
          </b>{" "}
          and{" "}
          <b>
            <code>closes</code>
          </b>{" "}
          on a <code>{"<button>"}</code>: a click sets the signal on, or off. They can be anywhere: in the dialog, outside it, in another
          component given the same signal. The button's own <code>onClick</code> runs first, with the signal as it was (the item a
          dialog asks about); <code>e.preventDefault()</code> there keeps it (a form that does not check).
        </li>
        <li>
          <b>The signal</b> is a boolean, or any value: with <code>value</code>, the dialog is open while the signal holds it; without, while
          it is truthy. Off is <code>false</code> for a boolean, <code>null</code> for anything else.
        </li>
      </ul>

      <h2>Examples</h2>
      <h3>Several dialogs, one signal</h3>
      <p>
        Each dialog names its <code>value</code>: the signal says which one is open, so only one ever is.
      </p>
      <Demo state={`which.value = ${JSON.stringify(which.value)}`}>
        <div>
          <button opens={which} value="profile">Profile</button> <button opens={which} value="delete">Delete…</button>
          <dialog class="dialog" modal={which} value="profile">
            <h3>Profile</h3>
            <p>One signal, two dialogs.</p>
            <footer>
              <button closes={which}>Close</button>
            </footer>
          </dialog>
          <dialog class="dialog" modal={which} value="delete">
            <h3>Delete the project?</h3>
            <p>The same signal, another value.</p>
            <footer>
              <button closes={which}>Keep it</button>
              <button closes={which}>Delete</button>
            </footer>
          </dialog>
        </div>
      </Demo>
      <Code>{`
        const which = signal<"profile" | "delete" | null>(null);

        <button opens={which} value="profile">Profile</button>
        <button opens={which} value="delete">Delete…</button>

        <dialog modal={which} value="profile">…</dialog>
        <dialog modal={which} value="delete">…</dialog>
      `}</Code>

      <h3>Open on an item</h3>
      <p>
        The signal holds the item itself: the dialog, with no <code>value</code>, is open while it is not <code>null</code>. As it closes,
        the signal is <code>null</code> at once, and the dialog is on the screen until its exit ends: so it shows the last item there was, a{" "}
        <code>memo</code>.
      </p>
      <Demo state={`person.value = ${person.value ? `{ name: ${JSON.stringify(person.value.name)}, … }` : "null"}`}>
        <div>
          {PEOPLE.map((p) => (
            <button onClick={() => (person.value = p)}>{p.name}</button>
          ))}
          <dialog class="dialog" modal={person}>
            <h3>{shown.value?.name}</h3>
            <p>Born in {shown.value?.born}.</p>
            <footer>
              <button closes={person}>Close</button>
            </footer>
          </dialog>
        </div>
      </Demo>
      <Code>{`
        const person = signal<Person | null>(null);
        const shown = memo<Person | null>((last) => person.value ?? last ?? null);

        {people.map((p) => <button onClick={() => (person.value = p)}>{p.name}</button>)}

        <dialog modal={person}>
          <h3>{shown.value?.name}</h3>
          <button closes={person}>Close</button>
        </dialog>
      `}</Code>

      <h3>An alert dialog</h3>
      <p>
        A question that must be answered: <code>role="alertdialog"</code>, and <code>closedby="none"</code> so neither <kbd>Esc</kbd> nor
        a click outside closes it. Only its buttons do.
      </p>
      <Demo state={`leaving.value = ${leaving.value}`}>
        <div>
          <button opens={leaving}>Leave the page</button>
          <dialog class="dialog" modal={leaving} role="alertdialog" closedby="none">
            <h3>Discard your changes?</h3>
            <p>They are not saved yet.</p>
            <footer>
              <button closes={leaving}>Stay</button>
              <button closes={leaving}>Discard</button>
            </footer>
          </dialog>
        </div>
      </Demo>
      <Code>{`
        <dialog modal={leaving} role="alertdialog" closedby="none">…</dialog>
      `}</Code>

      <h3>A drawer</h3>
      <p>The same dialog at the side of the page: only its CSS is a drawer's.</p>
      <Demo state={`menu.value = ${menu.value}`}>
        <div>
          <button opens={menu}>Menu</button>
          <dialog class="dialog drawer" modal={menu}>
            <h3>Menu</h3>
            <p>A dialog, slid in from the right.</p>
            <button closes={menu}>Close</button>
          </dialog>
        </div>
      </Demo>
      <Code>{`
        <dialog class="dialog drawer" modal={menu}>…</dialog>
      `}</Code>

      <h3>Animated in JavaScript</h3>
      <p>
        <code>enter</code> and <code>leave</code> on the dialog, the same as on any element: <code>enter</code> plays each time it opens,{" "}
        <code>leave</code> as it closes (its buttons, <kbd>Esc</kbd>, a click outside, your app), and fk closes it once what{" "}
        <code>leave</code> returns has ended: an <code>Animation</code>, a promise, a library's tween.
      </p>
      <Demo state={`moving.value = ${moving.value}`}>
        <div>
          <button opens={moving}>Open</button>
          <dialog class="dialog js" modal={moving} enter={pop} leave={drop}>
            <h3>Springy</h3>
            <p>In and out by the Web Animations API; the backdrop fades in CSS.</p>
            <footer>
              <button closes={moving}>Close</button>
            </footer>
          </dialog>
        </div>
      </Demo>
      <Code>{`
        const pop = (el: Element) => el.animate([{ opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1 }], { duration: 320, easing: "cubic-bezier(.3,1.5,.6,1)" });
        const drop = (el: Element) => el.animate([{ opacity: 1 }, { opacity: 0, scale: 0.92 }], { duration: 200 });
        // or a library's: (el) => animate(el, { opacity: 0, scale: 0.92 })   (anime.js)

        <dialog class="dialog" modal={open} enter={pop} leave={drop}>…</dialog>
      `}</Code>
      <p class="note">
        Opened again while its exit plays, it plays <code>enter</code> again, and stays open. What the two left on the element is taken
        off once it is closed: an <code>Animation</code> is cancelled, and a tween undone by its <code>revert()</code> (anime.js, GSAP).
        A library with no <code>revert()</code> (Motion) leaves its last values: write both ends in its <code>enter</code>,{" "}
        <code>{"{ opacity: [0, 1] }"}</code>.
      </p>
      <p>
        One made only while it is open, for a form that starts empty each time, closes the same way. With its exit in the CSS, write{" "}
        <code>leave</code> alone: the condition keeps it in the page until that ends.
      </p>
      <Code>{`
        {open.value && <dialog class="dialog" modal={open} leave={drop}>…</dialog>}
        {open.value && <dialog class="dialog" modal={open} leave>…</dialog>}   // .dialog[data-closing] in the CSS
      `}</Code>

      <h3>Closed by your app</h3>
      <p>
        Set the signal off where your code is done (a save that worked), instead of <code>closes</code> on the button:
      </p>
      <Code>{`
        const save = async () => {
          await saveProfile(name.value);
          editing.value = false;   // the dialog plays its exit and closes
        };

        <button onClick={save}>Save</button>
      `}</Code>

      <h2>Keyboard</h2>
      <p>The platform's own: fk only keeps the signal in step with it.</p>
      <Keys
        rows={[
          [["Esc"], "closes it (the signal set off), unless closedby says otherwise"],
          [["Tab"], "moves through the dialog's own elements; the page behind is inert"],
        ]}
      />
      <p>
        As it opens, the focus goes to its first element that takes it (or the one with <code>autofocus</code>); as it closes, back to
        what had it.
      </p>

      <h2>Accessibility</h2>
      <p>The demo at the top, as the page has it now: open it and close it, and watch the dialog's attributes.</p>
      <LiveHtml of={() => demo} />
      <ul class="points">
        <li>
          Named by its first heading (<code>aria-labelledby</code>), unless you named it.
        </li>
        <li>
          <code>aria-haspopup="dialog"</code> on the buttons that open it; <code>type="button"</code> on all of them, so none submits a
          form.
        </li>
        <li>
          <code>showModal()</code> gives the rest: the dialog role, the top layer, the page behind made inert.
        </li>
      </ul>

      <h2>Styling</h2>
      <Ref
        head={["Selector", "Matches"]}
        rows={[
          [<code>dialog[open]</code>, "the dialog while it is open (and while its exit plays)"],
          [<code>::backdrop</code>, "the layer behind it, over the page"],
          [<code>@starting-style</code>, "where it comes in from, as it opens"],
          [<code>[data-closing]</code>, "while its exit plays: fk waits for the animations it starts and its leave, then closes it (a spinner in the dialog goes on, and is not waited for)"],
          [<code>html:has(dialog:modal)</code>, "the page while one is open (to stop it from scrolling)"],
        ]}
      />

      <h2>On the server</h2>
      <p>
        The server writes the dialog closed, and the buttons with their <code>type</code>. A dialog whose signal is on as the page loads
        opens as it hydrates: a modal needs the script.
      </p>

      <h2>Attributes</h2>
      <Ref
        head={["Attribute", "On", "Takes", "Does"]}
        rows={[
          [<code>modal</code>, <code>{"<dialog>"}</code>, "a signal", "open while the signal holds its value (is truthy, without one)"],
          [<code>opens</code>, <code>{"<button>"}</code>, "a signal", "sets the signal to its value (true, without one)"],
          [<code>closes</code>, <code>{"<button>"}</code>, "a signal", "sets the signal off, while it holds its value"],
          [<code>value</code>, "all three", "any value, read once", "which dialog, of several on one signal"],
          [<code>closedby</code>, <code>{"<dialog>"}</code>, <code>"any" | "closerequest" | "none"</code>, "HTML's: what closes it (fk writes any)"],
          [<code>role="alertdialog"</code>, <code>{"<dialog>"}</code>, "", "a dialog that asks for an answer"],
          [<code>enter</code>, <code>{"<dialog>"}</code>, "a function of the element", "animates it each time it opens"],
          [<code>leave</code>, <code>{"<dialog>"}</code>, "a function of the element", "animates it as it closes; what it returns is waited for"],
        ]}
      />
      <Cost bytes="2,191" />

      <h2>Not included</h2>
      <ul class="points">
        <li>
          <b>A dialog that leaves the page usable</b>: that is a <a href="/components/popover">popover</a>.
        </li>
        <li>
          <b>Its position</b>: the browser centers it; a drawer, a sheet or a corner is its CSS.
        </li>
      </ul>
    </ComponentPage>
  );
};
