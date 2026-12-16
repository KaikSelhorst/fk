// /docs/ai: the AI assistants guides' overview (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description =
  "fk with an AI assistant: docs it reads, a project set up in two lines, a dev server it can ask what failed and what the page shows, and the habits it gets wrong.";

export default () => <GuidePage slug="ai" description={description} Page={Ai} />;

const Ai = () => (
  <>
    <h1>AI assistants</h1>
    <p class="lead">
      fk is newer than what most models learned from, so an assistant that has not read its docs writes React or Solid and calls it fk.
      fk gives it what it needs at each step: docs written for it to read, and a dev server that tells it what the running app does.
    </p>
    <table>
      <thead>
        <tr>
          <th>step</th>
          <th>what fk gives the assistant</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <a href="/docs/ai/project">Set up a project</a>
          </td>
          <td>
            two lines in <code>CLAUDE.md</code> or <code>AGENTS.md</code>, and <code>fk dev</code> registered as an MCP server
          </td>
        </tr>
        <tr>
          <td>
            <a href="/docs/ai/docs">Docs for assistants</a>
          </td>
          <td>
            the whole API in short (<code>/llms-small.txt</code>), every guide as Markdown, an index of them, all of them in one file
          </td>
        </tr>
        <tr>
          <td>
            <a href="/docs/ai/debugging">Debugging</a>
          </td>
          <td>
            <code>fk check</code> after each edit, the terminal with every error at the app's file and line, and five tools:{" "}
            <code>errors</code>, <code>logs</code>, <code>routes</code>, <code>page</code> (what the open tab shows, its signals by name) and{" "}
            <code>check</code>
          </td>
        </tr>
        <tr>
          <td>
            <a href="/docs/ai/mistakes">Common mistakes</a>
          </td>
          <td>the habits from other frameworks it brings, each with what fk does instead</td>
        </tr>
      </tbody>
    </table>
    <h2>In two minutes</h2>
    <p>
      In the app's folder, tell the assistant where fk's docs are, once, and give it <code>fk dev</code>'s tools:
    </p>
    <Code title="CLAUDE.md" lang="text">{`
      This app uses fk, a reactive web framework for Bun (not React, not Solid).
      Before writing fk code, read https://fk.selhorst.dev/llms-small.txt (the whole API in short);
      for more on a part, the guides https://fk.selhorst.dev/llms.txt links to.
      After an edit, run bunx fk check and fix what it lists.
      While fk dev runs: curl localhost:3000/__fk/dev/errors (and logs, routes, page) to see what failed and what the page shows.
    `}</Code>
    <Code title="terminal" lang="sh">{`
      claude mcp add --transport http fk http://localhost:3000/__fk/mcp
    `}</Code>
    <p>
      The first file is read at the start of each session; the second line gives an assistant with MCP the same answers as the{" "}
      <code>curl</code> commands, as tools it finds by itself. <a href="/docs/ai/project">Set up a project</a> has the same for Cursor and
      Codex.
    </p>
  </>
);
