import { signal } from "fk";

const Tab = (p: any) => <button class="tab" {...p} />;

export function Page() {
  const view = signal("code");
  const layout = signal("side");
  const menu = signal(false);
  const prefs = signal(false);
  const actions = signal(false);
  const tip = signal(false);
  const faq = signal("shipping");
  const formats = signal(["bold"]);
  const step = signal("one");
  const active = signal("x");
  const fruit = signal("pear");
  const picking = signal(false);
  return (
    <main>
      <div>
        <button tab={view} value="code">Code</button>
        <button tab={view} value="preview">Preview</button>
      </div>
      <section tabpanel={view} value="code">code</section>
      <section tabpanel={view} value="preview">preview</section>
      <button toggle={layout} value="side">Side</button>
      <div popover={menu}>menu</div>
      <button opens={prefs}>Open</button>
      <dialog modal={prefs}>prefs</dialog>
      <Tab tab={view} value="spread">Spread</Tab>
      <div menu={actions}><button>Copy</button></div>
      <div popover={menu} data-popover="manual">pinned</div>
      <div menu={actions} data-popover="manual"><button>Pinned</button></div>
      <span tooltip={tip}>Saves</span>
      <details open={faq} value="shipping"><summary>Shipping</summary></details>
      <details open={faq} value="returns"><summary>Returns</summary></details>
      <button toggle={formats} value="bold">B</button>
      <button toggle={formats} value="italic">I</button>
      <ul>
        <li><button tab={step} value="one">One</button></li>
        <li><button id="two" tab={step} value="two">Two</button></li>
      </ul>
      <input combobox={active} />
      <div>
        <div role="group"><li option={active} value="x">X</li></div>
        <div role="group"><li option={active} value="y">Y</li></div>
      </div>
      <button opens={picking}>{fruit.value}</button>
      <ul popover={picking} listbox={fruit}>
        <li option={fruit} value="apple">Apple</li>
        <li option={fruit} value="pear">Pear</li>
      </ul>
      <div role="toolbar"><button>B</button></div>
      <div role="menubar"><button opens={actions}>File</button></div>
      <section contextmenu={actions}>area</section>
      <section tabindex="-1" tabpanel={view} value="own">own</section>
    </main>
  );
}

/** Tabs only (the test DOM has no popover), to hydrate. */
/** Buttons given their attributes through a spread, or two at once: `type="button"` once, as the browser gives it. */
export function Buttons() {
  const open = signal(false);
  const bold = signal(false);
  const size = signal("L");
  return (
    <form>
      <button option={size} value="S">Small</button>
      <button option={size} value="L" type="submit">Large</button>
      <Tab option={size} value="M">Medium</Tab>
      <li option={size} value="N">None</li>
      <Tab opens={open}>Spread</Tab>
      <Tab opens={open} type="submit">Own type</Tab>
      <button opens={open} toggle={bold}>Two</button>
    </form>
  );
}

/** Two of them on one page, each a `renderToString` (#662). */
export function Install(p: { name: string }) {
  const tool = signal("bun");
  return (
    <section>
      <button tab={tool} value="bun">{p.name} with Bun</button>
      <button tab={tool} value="npm">{p.name} with npm</button>
      <pre tabpanel={tool} value="bun">bun add {p.name}</pre>
      <pre tabpanel={tool} value="npm">npm install {p.name}</pre>
    </section>
  );
}

/** Values cut in the middle of an emoji (#618). */
export function Halves() {
  const view = signal("\ud83c");
  const values = ["\ud83c", "\udf89", "\ufffd", "\ufffdd83c", "🎉"];
  return (
    <section>
      {values.map((v) => <button tab={view} value={v}>t</button>)}
      {values.map((v) => <p tabpanel={view} value={v}>p</p>)}
    </section>
  );
}

export function Tabs() {
  const view = signal("code");
  const step = signal("one");
  return (
    <main>
      <div>
        <button tab={view} value="code">Code</button>
        <button tab={view} value="preview">Preview</button>
        <Tab tab={view} value="spread">Spread</Tab>
      </div>
      <section tabpanel={view} value="code">code</section>
      <ul>
        <li><button tab={step} value="one">One</button></li>
        <li><button id="two" tab={step} value="two">Two</button></li>
      </ul>
    </main>
  );
}
