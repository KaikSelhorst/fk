// The guides: a sidebar and the page.
import { For, onCleanup, onMount } from "fk";
import { GUIDES, type Guide } from "../../pages/guides";

const SECTIONS = [...new Set(GUIDES.map((g) => g.section))];

// Coming from or going to a page without the sidebar (two layouts), one page fades out before the other fades in: a crossfade
// would draw one page's sidebar line across the other's text. Between guides this layout stays, so they fade.
const swapped = () => {
  const html = document.documentElement;
  html.dataset.layout = "swap";
  setTimeout(() => delete html.dataset.layout, 400);
};

export default (p: { children?: any }) => {
  onMount(swapped);
  onCleanup(() => typeof document !== "undefined" && swapped());
  return (
    <div class="docs">
      <aside class="sidebar">
        <For each={SECTIONS}>
          {(section: string) => (
            <>
              <h4>{section}</h4>
              <For each={GUIDES.filter((g) => g.section === section)}>
                {(g: Guide) => <a href={`/docs/${g.slug}`}>{g.title}</a>}
              </For>
            </>
          )}
        </For>
      </aside>
      <article class="content">{p.children}</article>
    </div>
  );
};
