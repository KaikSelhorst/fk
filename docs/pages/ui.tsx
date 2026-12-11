// The components' pages (/components/<slug>): the frame each one shares, and the blocks they are written with.
// A demo's look is the page's own CSS, the same text the page shows (<Look>): fk gives no CSS.
import { onCleanup, onMount, signal, type Children } from "fk";
import { tokens } from "../code";
import { COMPONENTS } from "../components";
import { Seo } from "./seo";

/** A component's page: its head tags, its content, and the links to the pages before and after it. */
export const ComponentPage = (p: { slug: string; description: string; children: Children }) => {
  const i = COMPONENTS.findIndex((c) => c.slug === p.slug);
  const before = COMPONENTS[i - 1];
  const after = COMPONENTS[i + 1];
  return (
    <>
      <Seo title={`${COMPONENTS[i]!.title} · Components`} description={p.description} path={`/components/${p.slug}`} />
      {p.children}
      <nav class="pager">
        <a href={before ? `/components/${before.slug}` : "/components"}>
          <small>← Previous</small>
          {before?.title ?? "Overview"}
        </a>
        {after && (
          <a class="next" href={`/components/${after.slug}`}>
            <small>Next →</small>
            {after.title}
          </a>
        )}
      </nav>
    </>
  );
};

/** The demo's CSS, applied to the page: the text a <Code lang="css"> beside it shows. */
export const Look = (p: { css: string }) => <style innerHTML={p.css} />;

/** A live demo, and the state of its signals as they change (what the app reads). */
export const Demo = (p: { children: Children; state?: Children }) => (
  <figure class="ui-demo">
    <div class="ui-stage">{p.children}</div>
    {p.state !== undefined && (
      <figcaption class="ui-state">
        <span>signal</span>
        <code>{p.state}</code>
      </figcaption>
    )}
  </figure>
);

/** A table: its header, and a row per entry. */
export const Ref = (p: { head: string[]; rows: Children[][] }) => (
  <table>
    <thead>
      <tr>
        {p.head.map((h) => (
          <th>{h}</th>
        ))}
      </tr>
    </thead>
    <tbody>
      {p.rows.map((r) => (
        <tr>
          {r.map((c) => (
            <td>{c}</td>
          ))}
        </tr>
      ))}
    </tbody>
  </table>
);

/** The keys: each key (several, "or") and what it does. */
export const Keys = (p: { rows: [keys: string[], does: Children][] }) => (
  <Ref
    head={["Key", "Does"]}
    rows={p.rows.map(([keys, does]) => [
      <>
        {keys.map((k, n) => (
          <>
            {n > 0 && " "}
            <kbd>{k}</kbd>
          </>
        ))}
      </>,
      does,
    ])}
  />
);

/** What it costs: gzip over the same app without it (bench/meta/components.ts). */
export const Cost = (p: { bytes: string }) => (
  <p class="note">
    An app that uses it carries {p.bytes} B (gzip, measured by <code>bench/meta/components.ts</code>); one that does not, 0 B: the compiler
    imports its module only where the attribute is written.
  </p>
);

/** An element's HTML as it is now, one element a line, the attributes of a long one each on its own line. */
function pretty(el: Element, depth = 0): string {
  const pad = "  ".repeat(depth);
  const attrs = [...el.attributes].map((a) => (a.value === "" ? a.name : `${a.name}="${a.value}"`));
  const tag = el.localName;
  let open = `<${tag}${attrs.map((a) => ` ${a}`).join("")}>`;
  if (pad.length + open.length > 76 && attrs.length > 1) open = `<${tag}\n${attrs.map((a) => `${pad}    ${a}`).join("\n")}\n${pad}>`;
  const kids = [...el.childNodes].filter((n) => n.nodeType === 1 || (n.nodeType === 3 && n.textContent!.trim() !== ""));
  if (kids.length === 0) return `${pad}${open}</${tag}>`;
  if (kids.length === 1 && kids[0]!.nodeType === 3) return `${pad}${open}${kids[0]!.textContent!.trim()}</${tag}>`;
  return [
    pad + open,
    ...kids.map((k) => (k.nodeType === 3 ? `${pad}  ${k.textContent!.trim()}` : pretty(k as Element, depth + 1))),
    `${pad}</${tag}>`,
  ].join("\n");
}

/** The HTML of what `of` gives (a demo's element), as the page has it now: follows every change fk makes to it. */
export const LiveHtml = (p: { of: () => Element | undefined; title?: string }) => {
  const html = signal("");
  onMount(() => {
    const el = p.of();
    if (el === undefined) return;
    const read = () => (html.value = pretty(el));
    read();
    const watch = new MutationObserver(read);
    watch.observe(el, { attributes: true, childList: true, subtree: true, characterData: true });
    onCleanup(() => watch.disconnect());
  });
  return (
    <figure class="code titled live-html" data-lang="tsx">
      <figcaption>{p.title ?? "The page now"}</figcaption>
      <pre>
        <code>{tokens(html.value, "tsx")}</code>
      </pre>
    </figure>
  );
};
