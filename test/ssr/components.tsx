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
      <span tooltip={tip}>Saves</span>
      <details open={faq} value="shipping"><summary>Shipping</summary></details>
      <details open={faq} value="returns"><summary>Returns</summary></details>
      <button toggle={formats} value="bold">B</button>
      <button toggle={formats} value="italic">I</button>
    </main>
  );
}
