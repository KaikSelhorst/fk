// The docs' search: a dialog over the page, its index (routes/search.json.tsx) fetched the first time it opens.
// Imported by the site's layout when the reader first searches (openSearch), so a page pays nothing for it before.
import { For, onCleanup, onMount, render, signal } from "fk";
import { href, navigate } from "fk/router";
import type { Entry, SearchIndex } from "../routes/search.json";

/** A section ready to search: its text in lowercase, beside what it shows. */
interface Row {
  entry: Entry;
  guide: SearchIndex["guides"][number];
  title: string;
  heading: string;
  text: string;
}

interface Hit {
  row: Row;
  score: number;
  /** the text around the first match, cut in parts: odd ones are the matches */
  snippet: string[];
  link: string;
}

// one fetch for the page's life, started when the dialog first opens
let rows: Promise<Row[]> | undefined;
const load = () =>
  (rows ??= fetch(href<string>("/search.json"))
    .then((r) => r.json() as Promise<SearchIndex>)
    .then((index) =>
      index.entries.map((entry) => {
        const guide = index.guides[entry[0]]!;
        return { entry, guide, title: guide.title.toLowerCase(), heading: entry[1].toLowerCase(), text: entry[3].toLowerCase() };
      }),
    ));

const words = (query: string) => query.toLowerCase().split(/\s+/).filter((w) => w !== "");

/** The text around the first match, its matches of `ws` cut out (odd parts). */
const snippetOf = (text: string, ws: string[]): string[] => {
  const lower = text.toLowerCase();
  const first = Math.min(...ws.map((w) => lower.indexOf(w)).filter((i) => i >= 0));
  let from = Number.isFinite(first) ? Math.max(0, first - 50) : 0;
  let to = Math.min(text.length, from + 160);
  // whole words at both ends
  if (from > 0) {
    const space = text.indexOf(" ", from);
    if (space !== -1 && space < first) from = space + 1;
  }
  if (to < text.length) {
    const space = text.lastIndexOf(" ", to);
    if (space > first) to = space;
  }
  const part = text.slice(from, to);
  const lowerPart = part.toLowerCase();
  const out: string[] = [];
  let i = 0;
  let last = 0;
  while (i < part.length) {
    const w = ws.find((w) => lowerPart.startsWith(w, i));
    if (w === undefined) {
      i++;
      continue;
    }
    out.push(part.slice(last, i), part.slice(i, i + w.length));
    i += w.length;
    last = i;
  }
  out.push(part.slice(last));
  if (from > 0) out[0] = "…" + out[0];
  if (to < text.length) out[out.length - 1] += "…";
  return out;
};

/** Every section with every word, the ones whose heading or guide has them first. */
const search = (all: Row[], query: string): Hit[] => {
  const ws = words(query);
  if (ws.length === 0) return [];
  const hits: Hit[] = [];
  for (const row of all) {
    let score = 0;
    let found = true;
    for (const w of ws) {
      const inHeading = row.heading.includes(w);
      const inTitle = row.title.includes(w);
      const inText = row.text.includes(w);
      if (!inHeading && !inTitle && !inText) {
        found = false;
        break;
      }
      score += (inHeading ? 10 : 0) + (inTitle ? 6 : 0) + (inText ? 1 : 0);
      if (row.heading.startsWith(w) || row.title.startsWith(w)) score += 3;
    }
    if (!found) continue;
    // a guide's opening (no heading) found by its title: the guide itself
    if (row.entry[1] === "" && ws.every((w) => row.title.includes(w))) score += 8;
    const [, , id, text] = row.entry;
    hits.push({ row, score, snippet: snippetOf(text, ws), link: `/docs/${row.guide.slug}${id === "" ? "" : `#${id}`}` });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 20);
};

const Glass = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);

/** Shows the dialog, unless it is shown already; closing it removes it. */
export const openSearch = () => {
  if (document.querySelector("dialog.search") !== null) return;
  const host = document.body.appendChild(document.createElement("div"));
  const close = () => {
    dispose();
    host.remove();
  };
  const dispose = render(() => <Search onClose={close} />, host);
};

const Search = (p: { onClose: () => void }) => {
  const query = signal("");
  const hits = signal<Hit[]>([]);
  const active = signal(0);
  const loading = signal(true);
  let all: Row[] = [];
  let dialog!: HTMLDialogElement;
  let input!: HTMLInputElement;
  let list!: HTMLUListElement;

  const run = () => {
    hits.value = search(all, query.value);
    active.value = 0;
  };
  // the guide, scrolled to the section: by the guides' layout once it has given the headings their ids
  // (the router's own scroll would run before, and find none), here when the guide is already shown
  const go = (hit: Hit | undefined) => {
    if (hit === undefined) return;
    p.onClose();
    const same = location.pathname === href<string>(`/docs/${hit.row.guide.slug}`);
    // (a guide's opening, no section: the router scrolls to its top)
    navigate(hit.link, { scroll: hit.row.entry[2] === "" });
    if (same) (document.getElementById(hit.row.entry[2]) ?? document.documentElement).scrollIntoView({ behavior: "instant" });
  };
  // a click on the backdrop (outside the box) lands on the dialog element itself
  const outside = (e: MouseEvent) => e.target === dialog && p.onClose();
  const typed = (e: Event) => {
    query.value = (e.target as HTMLInputElement).value;
    run();
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") move(1);
    else if (e.key === "ArrowUp") move(-1);
    else if (e.key === "Enter") go(hits.value[active.value]);
    else if (e.key === "Escape") p.onClose();
    else return;
    e.preventDefault();
  };
  const move = (by: number) => {
    const n = hits.value.length;
    if (n === 0) return;
    active.value = (active.value + by + n) % n;
    list.children[active.value]?.scrollIntoView({ block: "nearest" });
  };

  onMount(() => {
    dialog.showModal();
    input.focus();
    load().then(
      (r) => {
        all = r;
        loading.value = false;
        run();
      },
      () => (loading.value = false),
    );
    onCleanup(() => dialog.close());
  });

  return (
    <dialog
      class="search"
      ref={(el: HTMLDialogElement) => (dialog = el)}
      aria-label="Search the docs"
      onCancel={(e: Event) => {
        e.preventDefault();
        p.onClose();
      }}
      onClick={outside}
    >
      <div class="search-box">
        <label class="search-field">
          <Glass />
          <input
            ref={(el: HTMLInputElement) => (input = el)}
            type="search"
            placeholder="Search the docs"
            aria-label="Search the docs"
            autocomplete="off"
            spellcheck={false}
            value={query.value}
            onInput={typed}
            onKeyDown={keys}
          />
          <kbd>Esc</kbd>
        </label>
        <ul class="search-results" ref={(el: HTMLUListElement) => (list = el)} role="listbox">
          <For each={hits.value}>
            {(hit: Hit, i) => (
              <li role="option" aria-selected={active.value === i.value ? "true" : "false"}>
                <a
                  href={hit.link}
                  onMouseMove={() => (active.value = i.value)}
                  onClick={(e: MouseEvent) => {
                    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
                    e.preventDefault();
                    go(hit);
                  }}
                >
                  <span class="search-where">
                    {hit.row.guide.section} › {hit.row.guide.title}
                    {hit.row.entry[1] !== "" && <> › <b>{hit.row.entry[1]}</b></>}
                  </span>
                  <span class="search-text">
                    {hit.snippet.map((s, k) => (k % 2 === 1 ? <mark>{s}</mark> : s))}
                  </span>
                </a>
              </li>
            )}
          </For>
        </ul>
        {query.value.trim() !== "" && hits.value.length === 0 && (
          <p class="search-empty">{loading.value ? "Loading the index…" : `Nothing found for “${query.value.trim()}”.`}</p>
        )}
      </div>
    </dialog>
  );
};
