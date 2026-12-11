import { signal } from "fk";

const Tab = (p: any) => <button class="tab" {...p} />;

export function Page() {
  const view = signal("code");
  const layout = signal("side");
  const menu = signal(false);
  const prefs = signal(false);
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
    </main>
  );
}
