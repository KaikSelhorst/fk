// /docs/ai/project: setting up a project for an AI assistant (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description =
  "Set up an fk app for an AI assistant: what to write in CLAUDE.md or AGENTS.md, fk dev registered as an MCP server in Claude Code, Cursor and others, docs in an editor or a chat.";

export default () => <GuidePage slug="ai/project" description={description} Page={Project} />;

const Project = () => (
  <>
    <h1>Set up a project</h1>
    <p class="lead">
      Two things, once per app: where fk's docs are, in the file the assistant reads at the start of each session, and{" "}
      <code>fk dev</code>'s tools, registered as an MCP server.
    </p>
    <h2 id="instructions">The instructions file</h2>
    <p>
      <code>CLAUDE.md</code> for Claude Code, <code>AGENTS.md</code> for the tools that read that one (Codex, Cursor and others), at the
      app's root. Commit it: everyone on the app, and every assistant, gets it.
    </p>
    <Code title="CLAUDE.md" lang="text">{`
      This app uses fk, a reactive web framework for Bun (not React, not Solid).
      Before writing fk code, read https://fk.selhorst.dev/llms-small.txt (the whole API in short);
      for more on a part, the guides https://fk.selhorst.dev/llms.txt links to.
      After an edit, run bunx fk check and fix what it lists.
      While fk dev runs: curl localhost:3000/__fk/dev/errors (and logs, routes, page) to see what failed and what the page shows.
    `}</Code>
    <ul class="points">
      <li>
        <b>The first line</b> stops the guess: without it, an assistant that sees JSX writes React.
      </li>
      <li>
        <b>llms-small.txt</b> is about 5,500 tokens: the whole API and the rules assistants get wrong first. It fits in context in every
        session, where llms-full.txt (every guide) does not. See <a href="/docs/ai/docs">Docs for assistants</a>.
      </li>
      <li>
        <b>fk check</b> finds what is wrong without running the app, each problem at its file and line with the fix: the build's errors
        and the habits of other frameworks (<code>useState</code>, <code>"use client"</code>, <code>&lt;Show&gt;</code>). The assistant
        fixes them before you see them. See <a href="/docs/ai/debugging#check">Debugging</a>.
      </li>
      <li>
        <b>The last line</b> works with any assistant that runs commands, MCP or not. See <a href="/docs/ai/debugging">Debugging</a>.
      </li>
    </ul>
    <h2 id="mcp">fk dev as an MCP server</h2>
    <p>
      <code>fk dev</code> answers MCP at <code>/__fk/mcp</code>, on its own port: nothing to install, no package. Register it once; the
      assistant then finds the tools (<code>errors</code>, <code>logs</code>, <code>routes</code>, <code>page</code>) and calls them when it
      needs them. They answer while <code>fk dev</code> runs.
    </p>
    <Code title="Claude Code" lang="sh">{`
      claude mcp add --transport http fk http://localhost:3000/__fk/mcp

      # or for everyone on the app: written to .mcp.json, to commit
      claude mcp add --transport http --scope project fk http://localhost:3000/__fk/mcp
    `}</Code>
    <Code title=".mcp.json" lang="text">{`
      {
        "mcpServers": {
          "fk": { "type": "http", "url": "http://localhost:3000/__fk/mcp" }
        }
      }
    `}</Code>
    <Code title=".cursor/mcp.json" lang="text">{`
      {
        "mcpServers": {
          "fk": { "url": "http://localhost:3000/__fk/mcp" }
        }
      }
    `}</Code>
    <p>
      Any other client that takes an MCP server over HTTP takes the same URL. With <code>fk dev --port 4000</code>, the URL's port is 4000.
    </p>
    <h2 id="editors">In an editor, in a chat</h2>
    <ul class="points">
      <li>
        <b>An editor that indexes documentation</b> (Cursor's <code>@Docs</code>, for one) takes <code>https://fk.selhorst.dev/llms-full.txt</code>{" "}
        as a source.
      </li>
      <li>
        <b>A chat with no web access:</b> attach <code>llms-small.txt</code>, or paste a guide with <b>Copy as Markdown</b>, at the end of
        each guide.
      </li>
    </ul>
  </>
);
