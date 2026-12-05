// /docs/deploy/vercel: deploying a static build to Vercel (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk static site to Vercel: a vercel.json with clean URLs, built with Bun at each push.";

export default () => <GuidePage slug="deploy/vercel" description={description} Page={Vercel} />;

const Vercel = () => (
  <>
    <h1>Vercel</h1>
    <p>
      A <a href="/docs/deploy/static">static build</a>. Import the repository in Vercel; with this file at its root, each push builds and publishes. Vercel sees <code>bun.lock</code> and
      installs with Bun. <code>cleanUrls</code> serves <code>docs/x.html</code> at <code>/docs/x</code>, the URL the app links to;{" "}
      <code>404.html</code> answers any other path.
    </p>
    <Code title="vercel.json">{`
      {
        "buildCommand": "bunx fk build --static",
        "outputDirectory": "dist",
        "cleanUrls": true
      }
    `}</Code>
    <p class="note">
      Vercel runs Bun in its functions; fk's server has not been tested there yet. A static build works there.
    </p>
  </>
);
