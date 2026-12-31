import { signal } from "fk";

const Section = ({ title, ...p }: any) => <details class="card" {...p}><summary>{title}</summary></details>;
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
      <Section title="Shipping" open={faq} value="shipping" /><Section title="Returns" open={faq} value="returns" /><Section title="Plain" open />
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

/** Lists that this template does not tell whole: in rows, in a component, one item alone; and options in a role="group". */
export const Around = (p: any) => <span class="around"><button tab={p.of} value={p.name}>{p.name}</button></span>;
export function Rows() {
  const [view, deep, food, alone, one, two, all, form] = [signal("two"), signal("two"), signal("fig"), signal("a"), signal("apple"), signal("apple"), signal("all"), signal("apple")];
  const files = ["one", "two", "three"];
  return (
    <main>
      <ul id="rows">{files.map((f) => <li><button tab={view} value={f}>{f}</button></li>)}</ul>
      <div id="wrapped">{files.map((f) => <Around of={deep} name={f} />)}</div>
      <input combobox={food} />
      <ul id="foods">{["kiwi", "fig", "date"].map((f) => <li><a href="#" option={food} value={f}>{f}</a></li>)}</ul>
      <div id="alone"><button tab={alone} value="a">A</button></div>
      <div id="some"><button tab={all} value="all">All</button>{files.map((f) => <button tab={all} value={f}>{f}</button>)}</div>
      <input combobox={one} />
      <div id="group"><div role="group"><div option={one} value="apple">Apple</div><div option={one} value="pear">Pear</div></div></div>
      <div id="groups"><div role="group"><div option={two} value="apple">Apple</div></div><div role="group"><div option={two} value="pear">Pear</div></div></div>
      <form id="form"><div role="group"><div option={form} value="apple">Apple</div><div option={form} value="pear">Pear</div></div></form>
    </main>
  );
}

const Input = (p: any) => <input {...p} />;
/** A field that makes its own `value` of the one given, before its spread or after it; and a component that gives it on. */
const Money = ({ value, last, ...rest }: any) => (last ? <input {...rest} value={`$ ${value}`} /> : <input value={`$ ${value}`} {...rest} />);
const Framed = (p: any) => <span><Money {...p} /></span>;
/** A form's button named after its spread, with the `value` it makes or the one given; an <li> of a number of its own, and not. */
const Act = ({ value, own, ...rest }: any) => (own ? <button {...rest} name="act" value={`item-${value}`}>x</button> : <button {...rest} value={value} name="act">x</button>);
const Named = (p: any) => <button {...p} name="act">x</button>;
const Step = ({ value, ...rest }: any) => <li {...rest} value={value}>x</li>;
const Item = ({ nth, ...rest }: any) => (nth ? <li {...rest} value={nth}>x</li> : <li {...rest}>x</li>);

/** Fields with a tip or a context menu: written so, given through a component's spread, and with a component whose value it is (#692). */
export function Fields(p: { city: { value: string } }) {
  const tip = signal(false);
  const tips = signal<string | null>(null);
  const bold = signal<string | null>(null);
  const rest: any = { name: "sent" };
  return (
    <form>
      <input id="in" value="Lisbon" shows={tip} />
      <input id="menu" value="Menu" contextmenu={tip} />
      <input id="live" value={p.city.value} shows={tip} contextmenu={tip} />
      <input id="box" type="checkbox" value="weekly" shows={tip} />
      <input id="combo" value={p.city.value} combobox={bold} shows={tip} />
      <button id="do" name="do" value="publish" shows={tip}>Publish</button>
      <button id="rest" {...rest} value="rest" shows={tip}>Sent</button>
      <Input id="given" value="Given" shows={tip} />
      <Input id="given-live" value={p.city.value} shows={tip} />
      <Input id="given-combo" value="Pear" combobox={bold} />
      <button id="b" shows={tips} value="b">No field</button>
      <button id="t" name="t" toggle={bold} shows={tips} value="t">A toggle's</button>
      <Tab id="s" shows={tips} value="s">No field</Tab>
      <Money id="made" shows={tip} value={12} />
      <Money id="made-last" last shows={tip} value={p.city.value} />
      <Framed id="made-in" contextmenu={tip} value={7} />
      <Act id="act" own shows={tip} value={7} />
      <Act id="act-live" own contextmenu={tip} value={p.city.value} />
      <Act id="act-same" shows={tip} value={7} />
      <Named id="act-given" shows={tip} value={7} />
      <span id="tip" tooltip={tip}>Sent once</span>
      <ol><Item id="li" shows={tips} value={5} /><Item id="li-live" shows={tips} value={p.city.value.length} /><Item id="li-nth" nth={3} shows={tips} value={5} /><Step id="li-same" shows={tips} value={5} /></ol>
    </form>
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

const Row = (p: { user: { id: number }; open: any; view: any }) => (
  <li>
    <button id="b" opens={p.open} value={p.user.id}>{p.user.id}</button>
    <div id="m" popover={p.open} value={p.user.id}>{p.user.id}</div>
    <button id="t" tab={p.view} value={p.user.id}>{p.user.id}</button>
    <div id="p" tabpanel={p.view} value={p.user.id}>{p.user.id}</div>
  </li>
);
/** A row given another item once it is on the page (#640). */
export const Follows = (p: { user: any; open: any; view: any }) => <ul><Row user={p.user.value} open={p.open} view={p.view} /></ul>;
/** An accordion whose sections are a component's (#699). */
export const Sections = (p: { faq: any }) => <main><Section title="A" id="a" open={p.faq} value="a" /><Section title="B" id="b" open={p.faq} value="b" /></main>;
