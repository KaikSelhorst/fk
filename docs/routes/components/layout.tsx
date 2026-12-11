// /components: the overview and a page per component, with their list and the page's own headings ("On this page").
import { effect, For, signal } from "fk";
import { url } from "fk/router";
import { COMPONENTS, GROUPS, type ComponentDoc } from "../../components";
import { OnThisPage } from "../../pages/on-this-page";

export default (p: { children?: any }) => {
  // on a phone the list is behind a button, closed again by a navigation
  const open = signal(false);
  const here = url();
  effect(() => {
    void here.value.pathname;
    open.value = false;
  });
  const current = () => COMPONENTS.find((c) => `/components/${c.slug}` === here.value.pathname)?.title ?? "Overview";
  return (
    <div class="docs">
      <button class="menu-button" type="button" aria-expanded={open.value} onClick={() => (open.value = !open.value)}>
        {open.value ? "✕" : "☰"} {current()}
      </button>
      <aside class={{ sidebar: true, open: open.value }} aria-label="Components">
        <h4>Components</h4>
        <a href="/components">Overview</a>
        <For each={GROUPS}>
          {(group: string) => (
            <>
              <h4>{group}</h4>
              <For each={COMPONENTS.filter((c) => c.group === group)}>{(c: ComponentDoc) => <a href={`/components/${c.slug}`}>{c.title}</a>}</For>
            </>
          )}
        </For>
      </aside>
      <article class="content">{p.children}</article>
      <OnThisPage />
    </div>
  );
};
