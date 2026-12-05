// /docs/deploy/docker: deploying the server in a container (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk app with Docker: the built server runs on Bun, with a Dockerfile, its variables and a graceful shutdown.";

export default () => <GuidePage slug="deploy/docker" description={description} Page={Docker} />;

const Docker = () => (
  <>
    <h1>Docker</h1>
    <p>
      Ship <code>dist/</code> and the app's <code>.env</code> (or set its variables). The server bundles the app and its packages, so the
      machine needs Bun and nothing else. The exception is a package with native code (a <code>.node</code> file): it still needs its{" "}
      <code>node_modules</code> beside it. Any host that runs a container runs this one.
    </p>
    <Code title="Dockerfile">{`
      FROM oven/bun:1.4 AS build
      WORKDIR /app
      COPY . .
      RUN bun install --frozen-lockfile && bunx fk build

      FROM oven/bun:1.4
      WORKDIR /app
      COPY --from=build /app/dist ./dist
      ENV NODE_ENV=production PORT=3000
      EXPOSE 3000
      CMD ["bun", "dist/server.js"]
    `}</Code>
    <p>
      The server listens on <code>PORT</code> (3000 by default) on every interface. Hosts that choose the port set <code>PORT</code>{" "}
      themselves, and fk follows it, with nothing to configure.
    </p>
    <p>
      When the host stops the container (a deploy, a scale-down), it sends <code>SIGTERM</code>. The server then takes no new connection,
      finishes the requests it is answering and the work they left with <a href="/docs/server-functions#after">after()</a>, and exits.
      The host's grace period is the deadline (10 s for Docker, 5 s on Fly unless <code>kill_timeout</code> says otherwise). The{" "}
      <code>CMD</code> above runs Bun itself, not a shell, so the signal reaches it.
    </p>
  </>
);
