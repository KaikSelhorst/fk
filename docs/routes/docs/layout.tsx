// The guides: a sidebar and the page.
import { For } from "fk";
import { A } from "fk/router";
import { GUIDES, type Guide } from "../../pages/guides";

const SECTIONS = [...new Set(GUIDES.map((g) => g.section))];

export default (p: { children?: any }) => (
  <div class="docs">
    <aside class="sidebar">
      <For each={SECTIONS}>
        {(section: string) => (
          <>
            <h4>{section}</h4>
            <For each={GUIDES.filter((g) => g.section === section)}>{(g: Guide) => <A href={`/docs/${g.slug}`}>{g.title}</A>}</For>
          </>
        )}
      </For>
    </aside>
    <article class="content">{p.children}</article>
  </div>
);
