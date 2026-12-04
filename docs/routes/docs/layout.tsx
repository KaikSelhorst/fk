// The guides: their sections, the guide, and its own headings ("On this page").
import { effect, For, onCleanup, onMount, signal } from "fk";
import { url } from "fk/router";
import { GUIDES, type Guide } from "../../guides";
import { slug } from "../../slug";

const SECTIONS = [...new Set(GUIDES.map((g) => g.section))];

interface Heading {
  id: string;
  text: string;
  sub: boolean;
}

/**
 * The guide's h2 and h3, read once it shows (and again when a navigation
 * puts another guide in): each given an id and a link to itself, the one
 * being read marked as the page scrolls.
 */
const OnThisPage = () => {
  const items = signal<Heading[]>([]);
  const active = signal("");
  let headings: HTMLElement[] = [];
  let scrolled = "";
  const collect = () => {
    const article = document.querySelector(".content");
    if (article === null) return;
    headings = [...article.querySelectorAll<HTMLElement>("h2, h3")];
    const taken = new Set<string>();
    items.value = headings.map((h) => {
        const text = (h.querySelector(".anchor") ? [...h.childNodes].filter((n) => !(n instanceof HTMLElement && n.classList.contains("anchor"))).map((n) => n.textContent).join("") : h.textContent ?? "").trim();
        if (!h.id) {
          let id = slug(text) || "section";
          for (let i = 2; taken.has(id) || document.getElementById(id) !== null; i++) id = `${slug(text)}-${i}`;
          h.id = id;
        }
        taken.add(h.id);
        if (h.querySelector(".anchor") === null) {
          const a = document.createElement("a");
          a.className = "anchor";
          a.href = `#${h.id}`;
          a.textContent = "#";
          a.setAttribute("aria-label", `Link to ${text}`);
          h.prepend(a);
        }
        return { id: h.id, text, sub: h.tagName === "H3" };
      });
    // the address's #id, once per address: a heading's id is given here, after the browser and the router
    // looked for it (and the search navigates without the router's scroll)
    const wanted = decodeURIComponent(location.hash.slice(1));
    const target = wanted === "" || scrolled === location.href ? null : document.getElementById(wanted);
    if (target !== null) {
      target.scrollIntoView({ behavior: "instant" });
      scrolled = location.href;
    }
    spy();
  };
  // the last heading above the line under the header: the section being read
  const spy = () => {
    const line = 120;
    let current = headings[0]?.id ?? "";
    for (const h of headings) {
      if (h.getBoundingClientRect().top - line > 0) break;
      current = h.id;
    }
    // at the very bottom, the last one (a short last section never reaches the line)
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2 && headings.length > 0) current = headings[headings.length - 1]!.id;
    active.value = current;
  };
  onMount(() => {
    // a frame each: a scroll (a navigation's, back to the top) must not cancel the headings' reading
    // (the last guide's list stayed after its own link had scrolled the page)
    let reading = 0;
    let spying = 0;
    collect();
    const article = document.querySelector(".content");
    const watch = new MutationObserver(() => {
      cancelAnimationFrame(reading);
      reading = requestAnimationFrame(collect);
    });
    if (article !== null) watch.observe(article, { childList: true, subtree: true });
    const scrolled = () => {
      cancelAnimationFrame(spying);
      spying = requestAnimationFrame(spy);
    };
    addEventListener("scroll", scrolled, { passive: true });
    onCleanup(() => {
      watch.disconnect();
      removeEventListener("scroll", scrolled);
      cancelAnimationFrame(reading);
      cancelAnimationFrame(spying);
    });
  });
  return (
    <aside class="toc" aria-label="On this page">
      {items.value.length > 1 && (
        <>
          <h4>On this page</h4>
          <ul>
            <For each={items.value}>
              {(h: Heading) => (
                <li>
                  <a href={`#${h.id}`} class={{ sub: h.sub }} aria-current={active.value === h.id ? "location" : undefined}>
                    {h.text}
                  </a>
                </li>
              )}
            </For>
          </ul>
        </>
      )}
    </aside>
  );
};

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
