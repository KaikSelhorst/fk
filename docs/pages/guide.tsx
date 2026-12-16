// A guide's page: its title, its content, the guide as Markdown (for an AI assistant: see /docs/ai/docs),
// and the links to the guide before and after it (docs/guides.ts).
import { signal, type Children } from "fk";
import { GUIDES } from "../guides";
import { cue } from "../sound";
import { Seo, SITE } from "./seo";

/** The guide's Markdown (/docs/<guide>.md): copied for a chat, or opened. In a <nav>, so its own Markdown has none of it. */
const AsMarkdown = (p: { slug: string }) => {
  const url = `/docs/${p.slug}.md`;
  const copied = signal(false);
  const copy = async () => {
    try {
      // (a ClipboardItem of a promise: Safari copies only in the click's own task)
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": fetch(url).then((r) => r.blob()) })]);
    } catch {
      return;
    }
    cue("copy");
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  };
  return (
    <nav class="as-markdown" aria-label="This guide as Markdown">
      <button type="button" onClick={copy}>
        {copied.value ? "Copied" : "Copy as Markdown"}
      </button>
      <a href={url} rel="external">
        View as Markdown
      </a>
    </nav>
  );
};

export const GuidePage = (p: { slug: string; description: string; Page: () => Children }) => {
  const i = GUIDES.findIndex((g) => g.slug === p.slug);
  const guide = GUIDES[i]!;
  const before = GUIDES[i - 1];
  const after = GUIDES[i + 1];
  return (
    <>
      <Seo title={guide.head ?? guide.title} description={p.description} path={`/docs/${guide.slug}`} />
      <link rel="alternate" type="text/markdown" href={`${SITE}/docs/${guide.slug}.md`} />
      <p.Page />
      <AsMarkdown slug={guide.slug} />
      <nav class="pager">
        {before && (
          <a href={`/docs/${before.slug}`}>
            <small>← Previous</small>
            {before.title}
          </a>
        )}
        {after && (
          <a class="next" href={`/docs/${after.slug}`}>
            <small>Next →</small>
            {after.title}
          </a>
        )}
      </nav>
    </>
  );
};
