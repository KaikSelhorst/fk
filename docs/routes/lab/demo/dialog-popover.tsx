// fk's components, to see and try (GUIDELINES.md, "Components"; src/components/): a dialog, popovers, a menu,
// tooltips, toasts and an accordion, styled here by the page's own CSS. In fk dev only, as the Lab.
import { effect, For, signal } from "fk";
import { error, prerender } from "fk/routes";

export const paths = prerender<"/lab/demo/dialog-popover">(() => (process.env.NODE_ENV === "production" ? [] : [{}]), { only: true });

export const load = () => {
  if (process.env.NODE_ENV === "production") throw error({ message: "No Lab here" }, 404);
  return null;
};

const CSS = `
html { scrollbar-gutter: stable; }
html:has(dialog.demo:modal) { overflow: hidden; }

.demo-page h1 { font-size: 2rem; margin: 0 0 .5rem; }
.demo-page > p { color: var(--muted-fg); max-width: 44rem; margin: 0 0 2rem; }
.demo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr)); gap: 1.25rem; }
.demo-card { border: 1px solid var(--border); border-radius: 12px; background: var(--card); padding: 1.25rem; }
.demo-card h2 { font-size: 1rem; margin: 0 0 .25rem; }
.demo-card p { color: var(--muted-fg); font-size: .875rem; margin: 0 0 1rem; }
.demo-row { display: flex; gap: .5rem; flex-wrap: wrap; align-items: center; }

.demo-btn { font: inherit; font-size: .875rem; padding: .45rem .9rem; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--border-strong); background: var(--background); color: var(--foreground); }
.demo-btn:hover { background: var(--muted-bg); }
.demo-btn.primary { background: var(--foreground); color: var(--background); border-color: var(--foreground); }
.demo-btn.danger { color: var(--error); }
.demo-btn[aria-expanded="true"], .demo-btn:popover-open { background: var(--accent-bg); }

/* the dialog: in the top layer, a fade and a small rise each way */
dialog.demo { margin: auto; border: 1px solid var(--border); border-radius: 14px; padding: 1.5rem; width: min(28rem, calc(100vw - 2rem));
  background: var(--background); color: var(--foreground); box-shadow: 0 20px 60px rgb(0 0 0 / .25);
  transition: opacity 200ms, translate 200ms; }
dialog.demo::backdrop { background: rgb(0 0 0 / .45); backdrop-filter: blur(2px); transition: opacity 200ms; }
@starting-style { dialog.demo[open], dialog.demo[open]::backdrop { opacity: 0; } dialog.demo[open] { translate: 0 12px; } }
dialog.demo[data-closing] { opacity: 0; translate: 0 12px; }
dialog.demo[data-closing]::backdrop { opacity: 0; }
dialog.demo h2 { margin: 0 0 .25rem; font-size: 1.15rem; }
dialog.demo p { color: var(--muted-fg); margin: 0 0 1rem; font-size: .9rem; }
dialog.demo label { display: grid; gap: .3rem; font-size: .85rem; margin-bottom: .85rem; }
dialog.demo input[type=text] { font: inherit; padding: .45rem .6rem; border-radius: 8px; border: 1px solid var(--border-strong);
  background: var(--background); color: var(--foreground); }
dialog.demo .check { display: flex; gap: .5rem; align-items: center; }
dialog.demo footer { display: flex; justify-content: flex-end; gap: .5rem; margin-top: 1.25rem; }

/* the popovers: under their button (its implicit anchor), a fade */
.demo-pop { margin: 0; inset: auto; position-area: bottom span-right; margin-top: 6px; min-width: 12rem;
  border: 1px solid var(--border); border-radius: 10px; padding: .35rem; background: var(--background); color: var(--foreground);
  box-shadow: 0 10px 30px rgb(0 0 0 / .18); transition: opacity 150ms, translate 150ms; }
@starting-style { .demo-pop:popover-open { opacity: 0; translate: 0 -4px; } }
.demo-pop[data-closing] { opacity: 0; translate: 0 -4px; }
.demo-pop button { display: block; width: 100%; text-align: left; font: inherit; font-size: .875rem; padding: .45rem .6rem;
  border: 0; border-radius: 6px; background: none; color: inherit; cursor: pointer; }
.demo-pop button:hover, .demo-pop button:focus-visible { background: var(--muted-bg); outline: none; }
.demo-pop hr { border: 0; border-top: 1px solid var(--border); margin: .3rem 0; }
.demo-pop.info { padding: .85rem 1rem; max-width: 18rem; font-size: .85rem; color: var(--muted-fg); }

.demo-state { font-family: var(--font-mono, monospace); font-size: .8rem; display: grid; gap: .25rem; }
.demo-state b { display: inline-block; min-width: 5.5rem; font-weight: 500; }
.demo-on { color: var(--success); } .demo-off { color: var(--subtle); }
.demo-log { margin-top: .75rem; height: 7.5rem; overflow: auto; font-family: var(--font-mono, monospace); font-size: .75rem;
  color: var(--muted-fg); border-top: 1px solid var(--border); padding-top: .5rem; }
.demo-tip { margin: 0; inset: auto; position-area: top; margin-bottom: 6px; padding: .3rem .55rem; border: 0; border-radius: 6px;
  background: var(--foreground); color: var(--background); font-size: .75rem; transition: opacity 120ms; }
@starting-style { .demo-tip:popover-open { opacity: 0; } }
.demo-pop [aria-checked]::before { content: "  "; white-space: pre; }
.demo-pop [aria-checked="true"]::before { content: "✓ "; }
.demo-toasts { position: fixed; right: 1rem; bottom: 1rem; display: grid; gap: .5rem; margin: 0; padding: 0; list-style: none; z-index: 10; }
.demo-toasts li { display: flex; gap: .75rem; align-items: center; padding: .7rem .9rem; border-radius: 10px; border: 1px solid var(--border);
  background: var(--background); box-shadow: 0 10px 30px rgb(0 0 0 / .18); font-size: .875rem; transition: opacity 200ms, translate 200ms; }
@starting-style { .demo-toasts li { opacity: 0; translate: 0 8px; } }
.demo-toasts li[data-leaving] { opacity: 0; translate: 8px 0; }
.demo-toasts button { border: 0; background: none; color: var(--muted-fg); cursor: pointer; }
.demo-faq details { border-bottom: 1px solid var(--border); padding: .5rem 0; font-size: .875rem; }
.demo-faq summary { cursor: pointer; font-weight: 500; }
.demo-faq details p { margin: .4rem 0 0; }
.demo-tall { margin-top: 2rem; height: 120vh; border: 1px dashed var(--border-strong); border-radius: 12px; display: grid;
  place-items: start center; padding-top: 2rem; color: var(--subtle); font-size: .875rem; }
`;

export default function Demo() {
  const prefs = signal(false);
  const confirm = signal(false);
  const menu = signal(false);
  const info = signal(false);
  const wrap = signal(true);
  const tip = signal<string | null>(null);
  type Toast = { text: string; duration?: number };
  const toasts = signal<Toast[]>([]);
  const faq = signal<string | null>("shipping");
  let saves = 0;
  const name = signal("Ada Lovelace");
  const log = signal<string[]>([]);
  // (peek: called inside the effects below, which must not follow the log they write)
  const note = (line: string) => (log.value = [`${new Date().toLocaleTimeString()}  ${line}`, ...log.peek()].slice(0, 30));

  // every change of the four signals, whatever made it: a button, Esc, a click outside, code
  for (const [label, s] of [["prefs", prefs], ["confirm", confirm], ["menu", menu], ["info", info]] as const) {
    let first = true;
    effect(() => {
      const v = s.value;
      if (!first) note(`${label} = ${v}`);
      first = false;
    });
  }

  const pick = (item: string) => () => note(`menu: ${item}`);
  const state = (label: string, s: { value: boolean }) => (
    <div>
      <b>{label}</b> <span class={s.value ? "demo-on" : "demo-off"}>{s.value ? "true" : "false"}</span>
    </div>
  );

  return (
    <main class="page-body demo-page">
      <style>{CSS}</style>
      <h1>Components</h1>
      <p>
        fk's components: attributes on the platform's own elements, each tied to a signal. Open them with the buttons, close them with
        Esc, a click outside or their buttons; the state follows every way.
      </p>

      <div class="demo-grid">
        <section class="demo-card">
          <h2>Modal dialog</h2>
          <p>Focus moves in and back, Esc and a click outside close it, the page behind does not scroll. A dialog inside opens over it.</p>
          <div class="demo-row">
            <button class="demo-btn primary" opens={prefs}>Preferences</button>
            <button class="demo-btn" onClick={() => setTimeout(() => (prefs.value = true), 1000)}>Open from code in 1 s</button>
          </div>
        </section>

        <section class="demo-card">
          <h2>Popovers</h2>
          <p>Under their button, a click outside or Esc closes them; the button toggles its own (no reopening on its click).</p>
          <div class="demo-row">
            <button class="demo-btn" opens={menu}>Actions ▾</button>
            <button class="demo-btn" opens={info}>What is this?</button>
          </div>
        </section>

        <section class="demo-card">
          <h2>Tooltips</h2>
          <p>On hover after a wait (none from one to the next), at once on keyboard focus; Esc hides it, the pointer can reach it.</p>
          <div class="demo-row">
            <button class="demo-btn" shows={tip} value="bold" aria-label="Bold"><b>B</b></button>
            <button class="demo-btn" shows={tip} value="italic" aria-label="Italic"><i>I</i></button>
            <button class="demo-btn" shows={tip} value="link" aria-label="Link">🔗</button>
          </div>
          <span class="demo-tip" tooltip={tip} value="bold">Bold (Ctrl+B)</span>
          <span class="demo-tip" tooltip={tip} value="italic">Italic (Ctrl+I)</span>
          <span class="demo-tip" tooltip={tip} value="link">Insert a link (Ctrl+K)</span>
        </section>

        <section class="demo-card">
          <h2>Toasts</h2>
          <p>Gone after 4 s, kept while the pointer or the focus is on one; read out by a screen reader. "Offline" stays.</p>
          <div class="demo-row">
            <button class="demo-btn" onClick={() => (toasts.value = [...toasts.value, { text: `Saved (${++saves})`, duration: 4000 }])}>Save</button>
            <button class="demo-btn" onClick={() => (toasts.value = [...toasts.value, { text: "Offline", duration: 0 }])}>Go offline</button>
          </div>
        </section>

        <section class="demo-card demo-faq">
          <h2>Accordion</h2>
          <p>The platform's details, one open at a time by the signal; the summary's click sets it.</p>
          <details open={faq} value="shipping"><summary>Shipping</summary><p>Ships in 2 days. Free over $50.</p></details>
          <details open={faq} value="returns"><summary>Returns</summary><p>Within 30 days, in the box it came in.</p></details>
          <details open={faq} value="warranty"><summary>Warranty</summary><p>Two years, parts and labour.</p></details>
        </section>

        <section class="demo-card">
          <h2>State</h2>
          <p>The signals, as the app reads them.</p>
          <div class="demo-state">
            {state("prefs", prefs)}
            {state("confirm", confirm)}
            {state("menu", menu)}
            {state("info", info)}
          </div>
          <div class="demo-log">{() => log.value.map((l) => <div>{l}</div>)}</div>
        </section>
      </div>

      <div class="demo-tall">Scroll the page, then open the dialog: it stays put behind it.</div>

      <dialog class="demo" modal={prefs}>
        <h2>Preferences</h2>
        <p>Named by this heading, no id written.</p>
        <label>
          Display name
          <input type="text" value={name.value} onInput={(e) => (name.value = e.currentTarget.value)} />
        </label>
        <label class="check">
          <input type="checkbox" checked /> Email me about releases
        </label>
        <footer>
          <button class="demo-btn danger" opens={confirm}>Delete account…</button>
          <button class="demo-btn" closes={prefs}>Cancel</button>
          <button class="demo-btn primary" closes={prefs} onClick={() => note(`saved: ${name.value}`)}>Save</button>
        </footer>

        <dialog class="demo" modal={confirm}>
          <h2>Delete the account?</h2>
          <p>A dialog over a dialog: Esc closes this one only, focus goes back to the button that opened it.</p>
          <footer>
            <button class="demo-btn" closes={confirm}>Keep it</button>
            <button class="demo-btn danger" closes={confirm} onClick={() => note("deleted (not really)")}>Delete</button>
          </footer>
        </dialog>
      </dialog>

      <div class="demo-pop" menu={menu}>
        <button onClick={pick("rename")}>Rename</button>
        <button onClick={pick("duplicate")}>Duplicate</button>
        <button toggle={wrap}>Wrap lines</button>
        <hr />
        <button onClick={() => ((prefs.value = true), note("menu: preferences"))}>Preferences…</button>
      </div>

      <ol class="demo-toasts">
        <For each={toasts.value}>
          {(t) => (
            <li toast={toasts} value={t} leave>
              {t.text}
              <button closes={toasts} value={t} aria-label="Dismiss">✕</button>
            </li>
          )}
        </For>
      </ol>

      <div class="demo-pop info" popover={info}>
        A popover that is no menu: text only, closed by a click anywhere else or Esc.
      </div>
    </main>
  );
}
