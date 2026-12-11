// The guides: their sections, the guide, and its own headings ("On this page").
import { effect, For, signal } from "fk";
import { url } from "fk/router";
import { GUIDES, type Guide } from "../../guides";
import { OnThisPage } from "../../pages/on-this-page";

const SECTIONS = [...new Set(GUIDES.map((g) => g.section))];

export default (p: { children?: any }) => {
  // on a phone the sections are behind a button, closed again by a navigation
  const open = signal(false);
  const here = url();
  effect(() => {
    void here.value.pathname;
    open.value = false;
  });
  const current = () => GUIDES.find((g) => `/docs/${g.slug}` === here.value.pathname)?.title ?? "Docs";
  return (
    <div class="docs">
      <button class="menu-button" type="button" aria-expanded={open.value} onClick={() => (open.value = !open.value)}>
        {open.value ? "✕" : "☰"} {current()}
      </button>
      <aside class={{ sidebar: true, open: open.value }} aria-label="Guides">
        <For each={SECTIONS}>
          {(section: string) => (
            <>
              <h4>{section}</h4>
              <For each={GUIDES.filter((g) => g.section === section)}>{(g: Guide) => <a href={`/docs/${g.slug}`}>{g.title}</a>}</For>
            </>
          )}
        </For>
      </aside>
      <article class="content">{p.children}</article>
      <OnThisPage />
    </div>
  );
};
