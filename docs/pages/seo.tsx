// What search engines and link previews read of a page: its title, its description, its one
// URL (canonical: /docs, a trailing slash or a query string are the same page), and its preview.
// The site's own (its language, its name, its picture) are in routes/layout.tsx.

/** Where the docs are served: every canonical and preview URL is absolute. */
export const SITE = "https://fk.selhorst.dev";

export const Seo = (p: { title: string; description: string; path: string }) => (
  <>
    <title>{p.title} · fk</title>
    <meta name="description" content={p.description} />
    <link rel="canonical" href={SITE + p.path} />
    <meta property="og:title" content={p.title} />
    <meta property="og:description" content={p.description} />
    <meta property="og:url" content={SITE + p.path} />
  </>
);
