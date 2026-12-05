// /docs/deploy/render: deploying to Render (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk app to Render: a web service with the Docker runtime, created from a render.yaml blueprint.";

export default () => <GuidePage slug="deploy/render" description={description} Page={Render} />;

const Render = () => (
  <>
    <h1>Render</h1>
    <p>
      A web service with the Docker runtime, built from the <a href="/docs/deploy/docker">Dockerfile</a> at the repository's root. With this file at the repository's root, New → Blueprint creates it, and each push deploys.
      Render sets <code>PORT</code> (10000), and the server listens on it.
    </p>
    <Code title="render.yaml">{`
      services:
        - type: web
          name: my-app
          runtime: docker
          plan: free
          envVars:
            - key: SESSION_SECRET
              sync: false           # asked for when the Blueprint is created, never in the file
    `}</Code>
    <p>On the free plan, an idle service sleeps, and the next request waits for it to start.</p>
  </>
);
