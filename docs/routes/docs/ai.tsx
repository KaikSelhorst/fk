// /docs/ai: the AI assistants guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "fk's docs for AI assistants: llms.txt, llms-small.txt, llms-full.txt and every guide as Markdown, what to put in CLAUDE.md or AGENTS.md, and what assistants get wrong.";

export default () => <GuidePage slug="ai" description={description} Page={Ai} />;

const Ai = () => (
  <>
    <h1>AI assistants</h1>
    <p class="lead">
      fk is newer than what most models learned from, so an assistant that has not read its docs writes React or Solid and calls it fk.
      These docs are also written for it to read: every guide as Markdown, an index of them, and all of them in one file.
    </p>
    <table>
      <thead>
        <tr>
          <th>file</th>
          <th>what it is</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <a href="/llms.txt" rel="external">
              /llms.txt
            </a>
          </td>
          <td>
            what fk is, and each guide's Markdown with what it covers (the <a href="https://llmstxt.org">llms.txt</a> format): for an assistant
            that fetches the pages it needs
          </td>
        </tr>
        <tr>
          <td>
            <a href="/llms-full.txt" rel="external">
              /llms-full.txt
            </a>
          </td>
          <td>every guide, in the sidebar's order, in one file: for an assistant to read whole</td>
        </tr>
        <tr>
          <td>
            <a href="/llms-small.txt" rel="external">
              /llms-small.txt
            </a>
          </td>
          <td>
            the whole API in short, the rules assistants get wrong first, about a tenth of llms-full.txt: for an assistant to keep in context
            in every session
          </td>
        </tr>
        <tr>
          <td>
            <code>/docs/&lt;guide&gt;.md</code>
          </td>
          <td>
            one guide (<a href="/docs/reactivity.md" rel="external">/docs/reactivity.md</a>): its address with <code>.md</code> after it. Each guide
            has <b>Copy as Markdown</b> at its end, for a chat
          </td>
        </tr>
      </tbody>
    </table>
    <p>
      The guides' files are written by the build from the guides themselves, so they say what the site says, code blocks included.
      llms-small.txt is written by hand, short; fk's tests check that every name it imports is one fk exports and that its code parses.
    </p>
    <h2>In a project</h2>
    <p>
      Tell the assistant once, in the file it reads at the start of each session: <code>CLAUDE.md</code> for Claude Code,{" "}
      <code>AGENTS.md</code> for the tools that read that one (Codex, Cursor and others).
    </p>
    <Code title="CLAUDE.md" lang="text">{`
      This app uses fk, a reactive web framework for Bun (not React, not Solid).
      Before writing fk code, read https://fk.selhorst.dev/llms-small.txt (the whole API in short);
      for more on a part, the guides https://fk.selhorst.dev/llms.txt links to.
      While fk dev runs: curl localhost:3000/__fk/dev/errors (and logs, routes, page) to see what failed and what the page shows.
    `}</Code>
    <p>
      An editor that indexes documentation (Cursor's <code>@Docs</code>, for one) takes <code>https://fk.selhorst.dev/llms-full.txt</code> as
      a source. In a chat with no web access, attach the file, or paste a guide with Copy as Markdown.
    </p>
    <h2>While it runs</h2>
    <p>
      An assistant that runs <code>fk dev</code> reads what happens in its terminal: each request with its status and time, a server error
      with the file, the line and the code around it, and what the browser logs, warns and throws, mapped back to the app's files. See{" "}
      <a href="/docs/error-pages#in-development">Error pages</a>.
    </p>
    <p>
      It can also ask the running app. <code>fk dev</code> answers four tools, over MCP at <code>/__fk/mcp</code> and as JSON at{" "}
      <code>/__fk/dev/</code> and the tool's name:
    </p>
    <ul class="points">
      <li>
        <b>errors:</b> every error so far, the server's and the browser's, with the file, the line, the code around it and the app's frames.
      </li>
      <li>
        <b>logs:</b> the terminal's last lines.
      </li>
      <li>
        <b>routes:</b> each route with its URL pattern, file and exports, and the server functions by id.
      </li>
      <li>
        <b>page:</b> what the open tab shows, asked of the page itself: its URL, the layouts and page that render it with their params and
        the data each load returned, the signals alive on it by name, file and line with their values, and its text.
      </li>
    </ul>
    <Code title="terminal" lang="text">{`
      # once, for Claude Code (Cursor, Codex: the same URL as an HTTP server)
      claude mcp add --transport http fk http://localhost:3000/__fk/mcp

      # or from any shell, nothing to register
      curl localhost:3000/__fk/dev/page
      [{ "url": "/posts/hello",
         "routes": [{ "route": "/", "kind": "layout", "params": {}, "data": { "user": "ada" } },
                    { "route": "/posts/[slug]", "kind": "page", "params": { "slug": "hello" },
                      "data": { "title": "Post hello" } }],
         "signals": [{ "name": "likes", "at": "routes/posts/[slug].tsx:8", "count": 1, "values": [4] }],
         "text": "hi ada\\n\\nPost hello\\n4" }]
    `}</Code>
    <p>
      The signals are named by the compiler in <code>fk dev</code> only (<code>const likes = signal(3)</code> is <code>likes</code>); a
      build carries none of it, 0 B. The tools read, they never change the page. A page of another site cannot call them.
    </p>
    <h2>What assistants get wrong</h2>
    <p>Habits from other frameworks, each with what fk does instead:</p>
    <ul class="points">
      <li>
        <b>A component runs once.</b> There is no re-render, so no hooks and no dependency arrays: a signal's <code>.value</code> read in JSX
        updates that text or attribute alone (see <a href="/docs/reactivity">Reactivity</a>).
      </li>
      <li>
        <b>State is a signal:</b> <code>signal(0)</code>, read and written as <code>count.value</code>; not <code>useState</code>, not{" "}
        <code>count()</code>.
      </li>
      <li>
        <b>HTML's own names:</b> <code>class</code> and <code>for</code> (<code>className</code> and <code>htmlFor</code> are errors), a
        link is <code>&lt;a href&gt;</code>, a list is <code>.map()</code>, the head is a <code>&lt;title&gt;</code> written anywhere.
      </li>
      <li>
        <b>No directives:</b> no <code>"use client"</code> or <code>"use server"</code>. Code for the server is{" "}
        <code>server(fn)</code> from <code>fk/routes</code> (see <a href="/docs/server-functions">Server functions</a>), and a page's data
        is its <code>load</code> (see <a href="/docs/data">Loading data</a>).
      </li>
      <li>
        <b>Bun, not Node:</b> <code>bun</code> and <code>bunx fk</code>, not <code>npm</code> or <code>npx</code> (see{" "}
        <a href="/docs/installation">Installation</a>).
      </li>
    </ul>
  </>
);
