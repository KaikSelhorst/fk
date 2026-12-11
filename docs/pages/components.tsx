// /components: fk's unstyled components (GUIDELINES.md, "Components"), each live, its code and what fk
// gives. The look is this page's own (components.module.css): fk gives behavior and accessibility, no CSS.
import { For, signal } from "fk";
import { Code } from "../code";
import s from "./components.module.css";

const SECTIONS = [
  ["dialog", "Dialog"],
  ["popover", "Popover"],
  ["menu", "Menu"],
  ["tooltip", "Tooltip"],
  ["toast", "Toast"],
  ["accordion", "Accordion"],
  ["tabs", "Tabs"],
  ["toggle", "Toggle"],
  ["combobox", "Combobox"],
  ["platform", "The platform's own"],
] as const;

/** A component: what it is, it live, its code and what fk gives. */
const Section = (p: { id: string; title: string; lead: any; demo: any; code: string; gives: any[] }) => (
  <section class={s.section} id={p.id}>
    <h2>{p.title}</h2>
    <p>{p.lead}</p>
    <div class={s.grid}>
      <div>
        <div class={s.demo}>{p.demo}</div>
        <ul class={s.gives}>
          {p.gives.map((g) => (
            <li>{g}</li>
          ))}
        </ul>
      </div>
      <Code>{p.code}</Code>
    </div>
  </section>
);

const FRUITS = ["Apple", "Apricot", "Banana", "Blueberry", "Cherry", "Grape", "Lemon", "Mango", "Orange", "Peach", "Pear", "Plum"];

export function Components() {
  // dialog
  const dialog = signal<"profile" | "delete" | null>(null);
  const name = signal("Ada Lovelace");
  // popover and menu
  const info = signal(false);
  const actions = signal(false);
  const wrap = signal(true);
  const did = signal("");
  // tooltip
  const tip = signal<string | null>(null);
  // toast
  type Toast = { text: string; duration?: number };
  const toasts = signal<Toast[]>([]);
  let saves = 0;
  // accordion, tabs, toggles
  const faq = signal<string | null>("shipping");
  const tab = signal("account");
  const bold = signal(false);
  const align = signal("left");
  const marks = signal<string[]>(["bold"]);
  // combobox
  const query = signal("");
  const active = signal<string | null>(null);
  const chosen = signal("");
  const hits = signal(FRUITS);
  const typed = (e: Event) => {
    query.value = (e.target as HTMLInputElement).value;
    const q = query.value.toLowerCase();
    hits.value = FRUITS.filter((f) => f.toLowerCase().includes(q));
    active.value = hits.value[0] ?? null;
  };

  return (
    <>
      <h1>Components</h1>
      <p class={s.intro}>
        A dialog, a menu, tabs, a combobox: the behavior and the accessibility, no look. Each is an attribute on the platform's own element,
        tied to a signal your app owns, with <code>value</code> saying what the element stands for. fk gives the roles, the{" "}
        <code>aria-*</code>, the keys and the focus; you style the state HTML and ARIA already have. An app that uses none carries none of
        their code.
      </p>
      <ul class={s.index}>
        {SECTIONS.map(([id, title]) => (
          <li>
            <a href={`#${id}`}>{title}</a>
          </li>
        ))}
      </ul>

      <Section
        id="dialog"
        title="Dialog"
        lead={
          <>
            <code>modal</code> on a <code>{"<dialog>"}</code>, open while its signal holds its <code>value</code>. Several dialogs take turns
            on one signal; <code>opens</code> and <code>closes</code> on their buttons.
          </>
        }
        demo={
          <>
            <div class={s.row}>
              <button class={`${s.btn} ${s.primary}`} opens={dialog} value="profile">Edit profile</button>
              <button class={`${s.btn} ${s.danger}`} opens={dialog} value="delete">Delete…</button>
            </div>
            <dialog class={s.dialog} modal={dialog} value="profile">
              <h3>Edit profile</h3>
              <p>Esc, a click outside or Cancel close it; focus comes back to its button.</p>
              <label>
                Name
                <input type="text" value={name.value} onInput={(e) => (name.value = e.currentTarget.value)} />
              </label>
              <footer>
                <button class={s.btn} closes={dialog}>Cancel</button>
                <button class={`${s.btn} ${s.primary}`} closes={dialog}>Save</button>
              </footer>
            </dialog>
            <dialog class={s.dialog} modal={dialog} value="delete">
              <h3>Delete the project?</h3>
              <p>The same signal, another value: one dialog at a time.</p>
              <footer>
                <button class={s.btn} closes={dialog}>Keep it</button>
                <button class={`${s.btn} ${s.danger}`} closes={dialog}>Delete</button>
              </footer>
            </dialog>
          </>
        }
        code={`
          const dialog = signal<"profile" | "delete" | null>(null);

          <button opens={dialog} value="profile">Edit profile</button>
          <button opens={dialog} value="delete">Delete…</button>

          <dialog modal={dialog} value="profile">
            <h3>Edit profile</h3>
            …
            <button closes={dialog}>Cancel</button>
          </dialog>
          <dialog modal={dialog} value="delete">…</dialog>

          /* your CSS: in, and out while fk waits for it */
          @starting-style { dialog[open] { opacity: 0; } }
          dialog[data-closing] { opacity: 0; }
        `}
        gives={[
          <>
            <code>showModal()</code>: the top layer, focus moved in and back, the page behind inert
          </>,
          <>Esc and a click outside set the signal off (<code>null</code>, or <code>false</code> for a boolean)</>,
          <>
            <code>data-closing</code> while your exit plays, then <code>close()</code>
          </>,
          <>
            named by its first heading (<code>aria-labelledby</code>); its buttons get <code>aria-haspopup</code>
          </>,
        ]}
      />

      <Section
        id="popover"
        title="Popover"
        lead={
          <>
            <code>popover</code> given a signal: open while it holds its value. A click outside and Esc turn it off; its button is the
            platform's own invoker.
          </>
        }
        demo={
          <>
            <button class={s.btn} opens={info}>What is this?</button>
            <div class={`${s.pop} ${s.note}`} popover={info}>
              A popover: in the top layer, under its button with CSS anchor positioning, closed by a click anywhere else or Esc.
            </div>
          </>
        }
        code={`
          const info = signal(false);

          <button opens={info}>What is this?</button>
          <div popover={info}>A popover: …</div>

          /* under its button: the button is its anchor */
          [popover] { position-area: bottom span-right; margin: 6px 0 0; }
        `}
        gives={[
          <>
            <code>showPopover()</code> and <code>hidePopover()</code>, the signal following every way it opens and closes
          </>,
          <>
            its button as the invoker: <code>aria-expanded</code>, no reopening on the click that closes it
          </>,
          <>
            <code>data-closing</code> while your exit plays
          </>,
        ]}
      />

      <Section
        id="menu"
        title="Menu"
        lead={
          <>
            <code>menu</code> on a popover of actions, opened by <code>opens</code>. Its buttons are its items; a <code>toggle</code> in it
            is a checkbox item.
          </>
        }
        demo={
          <div>
            <div class={s.row}>
              <button class={s.btn} opens={actions}>Actions ▾</button>
            </div>
            <div class={s.pop} menu={actions}>
              <button onClick={() => (did.value = "Renamed")}>Rename</button>
              <button onClick={() => (did.value = "Duplicated")}>Duplicate</button>
              <button toggle={wrap}>Wrap lines</button>
              <hr />
              <button onClick={() => (did.value = "Archived")}>Archive</button>
            </div>
            <p class={s.said} aria-live="polite">
              {did.value || `Wrap lines: ${wrap.value ? "on" : "off"}`}
            </p>
          </div>
        }
        code={`
          const actions = signal(false);
          const wrap = signal(true);

          <button opens={actions}>Actions ▾</button>
          <div menu={actions}>
            <button onClick={rename}>Rename</button>
            <button onClick={duplicate}>Duplicate</button>
            <button toggle={wrap}>Wrap lines</button>
          </div>

          [aria-checked="true"]::before { content: "✓"; }
        `}
        gives={[
          <>
            <code>role="menu"</code>, <code>menuitem</code>, <code>menuitemcheckbox</code> with <code>aria-checked</code>
          </>,
          <>↑ ↓ Home End move, a letter jumps to the next item it starts; focus on the first item as it opens</>,
          <>closed once an item is chosen (a checkbox item stays), on Tab, Esc or a click outside; focus back to its button</>,
        ]}
      />

      <Section
        id="tooltip"
        title="Tooltip"
        lead={
          <>
            <code>tooltip</code> on the tip, <code>shows</code> on what it describes, with the same signal and value.
          </>
        }
        demo={
          <>
            <div class={s.group}>
              <button shows={tip} value="bold" aria-label="Bold"><b>B</b></button>
              <button shows={tip} value="italic" aria-label="Italic"><i>I</i></button>
              <button shows={tip} value="link" aria-label="Link">🔗</button>
            </div>
            <span class={s.tip} tooltip={tip} value="bold">Bold (Ctrl+B)</span>
            <span class={s.tip} tooltip={tip} value="italic">Italic (Ctrl+I)</span>
            <span class={s.tip} tooltip={tip} value="link">Insert a link (Ctrl+K)</span>
          </>
        }
        code={`
          const tip = signal<string | null>(null);

          <button shows={tip} value="bold" aria-label="Bold"><b>B</b></button>
          <span tooltip={tip} value="bold">Bold (Ctrl+B)</span>

          [role="tooltip"] { position-area: top; margin: 0 0 6px; }
        `}
        gives={[
          <>shown on hover after 600 ms (at once from one tip to the next) and on keyboard focus; not on touch</>,
          <>
            <code>role="tooltip"</code> and <code>aria-describedby</code>; a hint popover, so an open menu stays open
          </>,
          <>Esc hides it, wherever the focus is; the pointer can move onto it</>,
        ]}
      />

      <Section
        id="toast"
        title="Toast"
        lead={
          <>
            <code>toast</code> on each message, its signal a list: a toast is shown while the list has it, taken out once its{" "}
            <code>data-duration</code> ends.
          </>
        }
        demo={
          <>
            <div class={s.row}>
              <button class={s.btn} onClick={() => (toasts.value = [...toasts.value, { text: `Saved (${++saves})`, duration: 4000 }])}>
                Save
              </button>
              <button class={s.btn} onClick={() => (toasts.value = [...toasts.value, { text: "You are offline", duration: 0 }])}>
                Go offline
              </button>
            </div>
            <ol class={s.toasts}>
              <For each={toasts.value}>
                {(t) => (
                  <li toast={toasts} value={t} data-duration={t.duration} leave>
                    {t.text}
                    <button closes={toasts} value={t} aria-label="Dismiss">✕</button>
                  </li>
                )}
              </For>
            </ol>
          </>
        }
        code={`
          const toasts = signal<{ text: string; duration?: number }[]>([]);
          const save = () => (toasts.value = [...toasts.value, { text: "Saved", duration: 4000 }]);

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
        `}
        gives={[
          <>
            gone after <code>data-duration</code> ms (5000; <code>0</code> stays), its exit by <code>leave</code>
          </>,
          <>the time held while the pointer or the focus is on any toast, and while the page is hidden</>,
          <>read out by a screen reader (a live region there before the first toast), its buttons left out</>,
        ]}
      />

      <Section
        id="accordion"
        title="Accordion"
        lead={
          <>
            <code>open</code> given a signal on the platform's <code>{"<details>"}</code>: one value, one section open; a list, any.
          </>
        }
        demo={
          <div class={s.faq}>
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
        }
        code={`
          const faq = signal<string | null>("shipping");

          <details open={faq} value="shipping">
            <summary>Shipping</summary>
            <p>Ships in 2 days.</p>
          </details>
          <details open={faq} value="returns">…</details>

          // any open together: signal<string[]>(["shipping"])
        `}
        gives={[
          <>the summary's click sets the signal; the signal opens and closes the sections</>,
          <>
            the server writes <code>open</code> on the section the signal holds
          </>,
        ]}
      />

      <Section
        id="tabs"
        title="Tabs"
        lead={
          <>
            <code>tab</code> on each button, <code>tabpanel</code> on each panel, the same <code>value</code> tying them.
          </>
        }
        demo={
          <div class={s.tabs}>
            <div class={s.tablist} aria-label="Settings">
              <button tab={tab} value="account">Account</button>
              <button tab={tab} value="password">Password</button>
              <button tab={tab} value="billing">Billing</button>
            </div>
            <div tabpanel={tab} value="account">Your name, email and photo.</div>
            <div tabpanel={tab} value="password">Change it, and sign out everywhere else.</div>
            <div tabpanel={tab} value="billing">Your plan and its invoices.</div>
          </div>
        }
        code={`
          const tab = signal("account");

          <div aria-label="Settings">
            <button tab={tab} value="account">Account</button>
            <button tab={tab} value="password">Password</button>
          </div>
          <div tabpanel={tab} value="account">…</div>
          <div tabpanel={tab} value="password">…</div>

          [role="tab"][aria-selected="true"] { border-bottom-color: currentColor; }
        `}
        gives={[
          <>
            <code>tablist</code>, <code>tab</code>, <code>tabpanel</code>, <code>aria-selected</code>, <code>aria-controls</code>
          </>,
          <>
            ← → (↑ ↓ with <code>aria-orientation="vertical"</code>), Home and End; one stop in the Tab order
          </>,
          <>
            the other panels <code>hidden</code>, in the server's HTML too
          </>,
        ]}
      />

      <Section
        id="toggle"
        title="Toggle"
        lead={
          <>
            <code>toggle</code> on a button: without a value, a boolean flipped; with one, a group with one pressed; a list, each its
            own.
          </>
        }
        demo={
          <div class={s.stack}>
            <div class={s.row}>
              <div class={s.group}>
                <button toggle={bold} aria-label="Bold"><b>B</b></button>
              </div>
              <div class={s.group} aria-label="Alignment">
                <button toggle={align} value="left">Left</button>
                <button toggle={align} value="center">Center</button>
                <button toggle={align} value="right">Right</button>
              </div>
              <div class={s.group} aria-label="Marks">
                <button toggle={marks} value="bold"><b>B</b></button>
                <button toggle={marks} value="italic"><i>I</i></button>
                <button toggle={marks} value="underline"><u>U</u></button>
              </div>
            </div>
            <div class={s.preview} style={{ "text-align": align.value }}>
              bold: {bold.value ? "on" : "off"} · align: {align.value} · marks: {marks.value.join(", ") || "none"}
            </div>
          </div>
        }
        code={`
          const bold = signal(false);
          const align = signal("left");
          const marks = signal<string[]>(["bold"]);

          <button toggle={bold}>B</button>

          <button toggle={align} value="left">Left</button>
          <button toggle={align} value="center">Center</button>

          <button toggle={marks} value="bold">B</button>
          <button toggle={marks} value="italic">I</button>

          [aria-pressed="true"] { background: var(--muted); }
        `}
        gives={[
          <>
            <code>aria-pressed</code>, <code>type="button"</code>, the click
          </>,
          <>in a menu, a checkbox item instead</>,
        ]}
      />

      <Section
        id="combobox"
        title="Combobox"
        lead={
          <>
            <code>combobox</code> on the input, <code>option</code> on each item: the signal holds the active one, which ↑ ↓ move and
            Enter clicks.
          </>
        }
        demo={
          <div class={s.combo}>
            <input type="text" placeholder="A fruit" aria-label="Fruit" value={query.value} onInput={typed} combobox={active} />
            <ul>
              <For each={hits.value}>
                {(f) => (
                  <li option={active} value={f} onClick={() => (chosen.value = f)}>
                    {f}
                  </li>
                )}
              </For>
              {hits.value.length === 0 && <li class={s.empty}>No fruit</li>}
            </ul>
            <p class={s.said}>{chosen.value && `Chosen: ${chosen.value}`}</p>
          </div>
        }
        code={`
          const active = signal<string | null>(null);

          <input combobox={active} value={query.value} onInput={typed} />
          <ul>
            <For each={hits.value}>
              {(f) => <li option={active} value={f} onClick={() => choose(f)}>{f}</li>}
            </For>
          </ul>

          [role="option"][aria-selected="true"] { background: var(--muted); }
        `}
        gives={[
          <>
            <code>combobox</code>, <code>listbox</code>, <code>option</code>, <code>aria-activedescendant</code>, the focus kept in the input
          </>,
          <>↑ ↓ through the options in the page's order, wrapping; Enter clicks the active one (its link or button)</>,
          <>the active option scrolled into view</>,
        ]}
      />

      <section class={s.section} id="platform">
        <h2>The platform's own</h2>
        <p>What HTML already does is no component of fk's: write the element, style it, read and set it as any input.</p>
        <div class={s.grid}>
          <div class={s.demo}>
            <div class={s.native}>
              <label>
                <input type="checkbox" checked /> Checkbox
              </label>
              <label>
                <input type="checkbox" role="switch" /> Switch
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
            </div>
          </div>
          <table class={s.table}>
            <thead>
              <tr>
                <th>For</th>
                <th>Write</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>A checkbox, radios</td>
                <td>
                  <code>{'<input type="checkbox">'}</code>, <code>{'<input type="radio" name>'}</code> (the arrows between radios are the
                  browser's)
                </td>
              </tr>
              <tr>
                <td>A switch</td>
                <td>
                  <code>{'<input type="checkbox" role="switch">'}</code>
                </td>
              </tr>
              <tr>
                <td>A select</td>
                <td>
                  <code>{"<select>"}</code>; <code>appearance: base-select</code> to style it all where the browser has it
                </td>
              </tr>
              <tr>
                <td>A slider, a number, a password, a one-time code</td>
                <td>
                  <code>type="range"</code>, <code>"number"</code>, <code>"password"</code>, <code>autocomplete="one-time-code"</code>
                </td>
              </tr>
              <tr>
                <td>Progress, a meter, a separator</td>
                <td>
                  <code>{"<progress>"}</code>, <code>{"<meter>"}</code>, <code>{"<hr>"}</code>
                </td>
              </tr>
              <tr>
                <td>A form's fields and checks</td>
                <td>
                  <code>{"<label>"}</code>, <code>{"<fieldset>"}</code>, <code>required</code>, <code>:user-invalid</code>
                </td>
              </tr>
              <tr>
                <td>An alert dialog, a drawer</td>
                <td>
                  <code>modal</code> with <code>role="alertdialog"</code>; <code>modal</code> with a drawer's CSS
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
