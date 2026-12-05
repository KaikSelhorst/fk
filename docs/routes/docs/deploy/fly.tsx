// /docs/deploy/fly: deploying to Fly.io (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk app to Fly.io: its container built from the repository's Dockerfile, with fly.toml.";

export default () => <GuidePage slug="deploy/fly" description={description} Page={Fly} />;

const Fly = () => (
  <>
    <h1>Fly.io</h1>
    <p>
      Fly.io runs the app's container, built from the <a href="/docs/deploy/docker">Dockerfile</a> at the repository's root.
    </p>
    <p>
      <code>fly launch</code> reads the Dockerfile and writes <code>fly.toml</code>; <code>fly deploy</code> ships each new version. Set
      the <code>.env</code> variables with <code>fly secrets set</code>.
    </p>
    <Code title="fly.toml">{`
      app = "my-app"
      primary_region = "gru"

      [http_service]
        internal_port = 3000        # the PORT the Dockerfile sets
        force_https = true
        auto_stop_machines = "stop"
        auto_start_machines = true
        min_machines_running = 0
    `}</Code>
    <Code title="terminal">{`
      $ fly launch
      $ fly secrets set SESSION_SECRET=…
      $ fly deploy
    `}</Code>
    <p>
      With <code>min_machines_running = 0</code>, an idle app stops and starts again on the next request, which waits for it.{" "}
      <code>1</code> keeps one running.
    </p>
  </>
);
