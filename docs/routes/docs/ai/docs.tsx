// /docs/ai/docs: fk's docs as an AI assistant reads them (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description =
  "fk's docs for AI assistants: llms-small.txt (the whole API in short), llms.txt, llms-full.txt and every guide as Markdown, which to use when, and how they stay true.";

export default () => <GuidePage slug="ai/docs" description={description} Page={Docs} />;

const Docs = () => (
  <>
    <h1>Docs for assistants</h1>
    <p class="lead">
      Every page of these docs is also written for an assistant to read: as Markdown, in an index, all in one file, and the whole API in
      short.
    </p>
    <table>
      <thead>
        <tr>
          <th>file</th>
          <th>what it is</th>
          <th>for</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <a href="/llms-small.txt" rel="external">
              /llms-small.txt
            </a>
          </td>
          <td>the whole API in short, the rules assistants get wrong first: about 5,500 tokens</td>
          <td>keeping in context, in every session</td>
        </tr>
        <tr>
          <td>
            <a href="/llms.txt" rel="external">
              /llms.txt
            </a>
          </td>
          <td>
            what fk is, and each guide's Markdown with what it covers (the <a href="https://llmstxt.org">llms.txt</a> format)
          </td>
          <td>an assistant that fetches the pages it needs</td>
        </tr>
        <tr>
          <td>
            <a href="/llms-full.txt" rel="external">
              /llms-full.txt
            </a>
          </td>
          <td>every guide, in the sidebar's order, in one file: about ten times llms-small.txt</td>
          <td>reading whole once, an editor's documentation index</td>
        </tr>
        <tr>
          <td>
            <code>/docs/&lt;guide&gt;.md</code>
          </td>
          <td>
            one guide: its address with <code>.md</code> after it (<a href="/docs/reactivity.md" rel="external">/docs/reactivity.md</a>), and{" "}
            <b>Copy as Markdown</b> at the end of each guide
          </td>
          <td>one part in depth, a chat</td>
        </tr>
      </tbody>
    </table>
    <h2 id="which">Which one</h2>
    <ul class="points">
      <li>
        <b>Start with llms-small.txt.</b> Most of what an assistant writes wrong in fk is a habit (a hook, <code>className</code>, a{" "}
        <code>"use client"</code>), and its first section answers those. See <a href="/docs/ai/mistakes">Common mistakes</a>.
      </li>
      <li>
        <b>Then the guide for the part at hand,</b> from llms.txt: the guide on forms before a form, on WebSockets before a socket.
      </li>
      <li>
        <b>llms-full.txt</b> only where a whole read is cheap: an editor that indexes it once, a model with a long context and a question
        across many parts.
      </li>
    </ul>
    <h2 id="true">How they stay true</h2>
    <ul class="points">
      <li>
        <b>The guides' files are written by the build from the guides themselves,</b> so they say what the site says, code blocks included.
      </li>
      <li>
        <b>llms-small.txt is written by hand,</b> short. fk's tests check that every name its code imports is one fk exports, that its code
        parses, and that the files of <code>routes/</code> it lists are the ones fk looks for. A rename in fk that it misses fails the tests.
      </li>
    </ul>
  </>
);
