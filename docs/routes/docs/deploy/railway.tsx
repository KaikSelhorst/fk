// /docs/deploy/railway: deploying to Railway (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk app to Railway: the repository's Dockerfile built and run at each push, on the port Railway sets.";

export default () => <GuidePage slug="deploy/railway" description={description} Page={Railway} />;

const Railway = () => (
  <>
    <h1>Railway</h1>
    <p>
      Create a project from the repository: Railway builds the <a href="/docs/deploy/docker">Dockerfile</a> at its root and runs its <code>CMD</code>, at each push. No
      file to add. Railway sets <code>PORT</code>, and the server listens on it. Then:
    </p>
    <ul class="points">
      <li>
        <b>A public address:</b> in the service's settings, under Networking, Generate Domain.
      </li>
      <li>
        <b>The <code>.env</code> variables</b> go in the service's Variables.
      </li>
      <li>
        <b>From the terminal</b> instead of a repository: <code>railway up</code> ships the folder.
      </li>
    </ul>
  </>
);
