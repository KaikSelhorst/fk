// /docs/head: the Head and status guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Set the page's <title>, <meta>, <link> and <html lang> from any component, on the server and in the browser, and the response's status.";

export default () => <GuidePage slug="head" description={description} Page={Head} />;

const Head = () => (
  <>
    <h1>Head and status</h1>
    <p>
      <code>&lt;title&gt;</code>, <code>&lt;meta&gt;</code> and <code>&lt;link&gt;</code> written in any component go to the document's head,
      on the server and in the browser, and <code>&lt;html lang&gt;</code> to the document's <code>&lt;html&gt;</code>. One per key; the
      latest rendered wins and the one before is back when it goes. Nothing to import. A <code>&lt;title&gt;</code> inside an{" "}
      <code>&lt;svg&gt;</code>, written there or by a component (<code>{"<Icon><title>Close</title></Icon>"}</code>), is the SVG's own: its
      tooltip and its name for screen readers.
    </p>
    <Code>{`
      const Post = () => (
        <article>
          <title>{post.value.title} · Blog</title>
          <meta name="description" content={post.value.summary} />
          <h1>{post.value.title}</h1>
        </article>
      );

      // a server of your own: the status of the response
      const NotFound = () => (
        <>
          <title>Not found</title>
          <Status code={404} />
        </>
      );
    `}</Code>
    <h2>One per key</h2>
    <p>
      Two elements with the same key are one: the one rendered last is in the head, and when it goes (its page left, its branch closed) the
      one before is back. What makes the key:
    </p>
    <table>
      <thead>
        <tr>
          <th>element</th>
          <th>its key</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <code>&lt;title&gt;</code>
          </td>
          <td>one for the document</td>
        </tr>
        <tr>
          <td>
            <code>&lt;meta&gt;</code>
          </td>
          <td>
            its <code>name</code>, <code>property</code> (Open Graph), <code>http-equiv</code>, or <code>charset</code>, and its{" "}
            <code>media</code> (a <code>theme-color</code> for light and one for dark)
          </td>
        </tr>
        <tr>
          <td>
            <code>&lt;link&gt;</code>
          </td>
          <td>
            its <code>rel</code> and <code>href</code> (a live <code>href</code>: the key of the new one); <code>rel</code> alone for{" "}
            <code>canonical</code>; an icon's <code>rel</code>, <code>sizes</code>, <code>type</code> and <code>media</code> (an SVG icon and a
            32×32 PNG: two)
          </td>
        </tr>
      </tbody>
    </table>
    <p>So a layout sets the defaults and a page under it overrides what it needs, the rest kept:</p>
    <Code title="routes/layout.tsx">{`
      export default (p: { children: Children }) => (
        <>
          <title>Blog</title>
          <meta name="description" content="Notes on building fast web apps" />
          <meta property="og:site_name" content="Blog" />
          <link rel="icon" href="/favicon.svg" />
          {p.children}
        </>
      );
    `}</Code>
    <Code title="routes/posts/[slug].tsx">{`
      export default (p: PageProps<typeof load>) => (
        <article>
          <title>{p.data.title} · Blog</title>                       {/* replaces "Blog" while the post shows */}
          <meta name="description" content={p.data.summary} />       {/* replaces the layout's */}
          <meta property="og:image" content={p.data.cover} />        {/* added: no other og:image */}
          <link rel="canonical" href={\`https://blog.example/posts/\${p.data.slug}\`} />
          <h1>{p.data.title}</h1>
        </article>
      );
      // back on the home page: "Blog" and the layout's description again, og:image and the canonical gone
    `}</Code>
    <p>A title follows its text, and attributes their signals: the head is as live as the page.</p>
    <Code>{`
      <title>{unread.value > 0 ? \`(\${unread.value}) Inbox\` : "Inbox"}</title>
      <meta name="theme-color" content={dark.value ? "#09090b" : "#ffffff"} />
    `}</Code>
    <h2 id="lang">The document's language</h2>
    <p>
      <code>&lt;html lang="en" /&gt;</code>, in the root layout, writes the page's language on the document's <code>&lt;html&gt;</code>:
      what screen readers read it in, and what search engines index it as. It takes attributes only, since fk writes the document around the
      app; with children, it is an error that says so. A language written right to left (Arabic, Hebrew, Persian…) gets{" "}
      <code>dir="rtl"</code> with it.
    </p>
    <Code title="routes/layout.tsx">{`
      export default (p: { children: Children }) => (
        <>
          <html lang="en" />
          <title>Blog</title>
          {p.children}
        </>
      );
    `}</Code>
    <p>
      With <a href="/docs/i18n">several languages</a>, fk writes each page's locale there itself: an <code>&lt;html lang&gt;</code> of the
      app's would take its place.
    </p>
    <h2>Status</h2>
    <p>
      With <code>routes/</code>, a page's status comes from its load, and the folder's <a href="/docs/error-pages">error page</a> shows it.
      A <code>&lt;Status&gt;</code> there is an error that says so.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => (await db.post(params.slug)) ?? error({ message: "No such post" }, 404);
    `}</Code>
    <p>
      In <a href="/docs/own-server">your own server</a>, <code>&lt;Status code&gt;</code> sets the response's status from the page:
    </p>
    <Code>{`
      import { Status } from "fk";

      const NotFound = () => (
        <>
          <Status code={404} />
          <h1>Not found</h1>
        </>
      );
    `}</Code>
  </>
);
