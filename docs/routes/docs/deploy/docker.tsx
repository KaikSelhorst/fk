// /docs/deploy/docker: deploying the server in a container (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../../code";
import { GuidePage } from "../../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Deploy an fk app with Docker: the built server runs on Bun, or as one executable, with a Dockerfile, its variables and a graceful shutdown.";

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
      FROM oven/bun:1.5 AS build
      WORKDIR /app
      COPY . .
      RUN bun install --frozen-lockfile && bunx fk build

      FROM oven/bun:1.5
      WORKDIR /app
      COPY --from=build /app/dist ./dist
      # what the app writes: a SQLite file, uploads
      RUN mkdir data && chown bun data
      ENV NODE_ENV=production PORT=3000
      EXPOSE 3000
      USER bun
      CMD ["bun", "dist/server.js"]
    `}</Code>
    <p>
      <code>USER bun</code> runs the server as the image's own user, not as root: it can read <code>dist/</code> and not write it, so nothing
      that gets a file written by the server replaces its code. What the app writes goes in <code>data/</code> (
      <code>sqliteStore("data/sessions.sqlite")</code>); an app that writes nothing leaves that line out. A volume mounted there has to
      belong to that user too: Docker's named volumes take the folder's owner, a host's folder keeps its own.
    </p>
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
    <h2 id="executable">One executable</h2>
    <p>
      <code>fk build --compile</code> writes <code>dist/server</code>: the server compiled ahead of time, with Bun's runtime, the client's
      files and the static pages in it. The image then needs no Bun, only that one file. It starts in 11 ms instead of 30 (the blog of the
      benchmarks, from the command to its home answered) and answers as fast. That matters on a host that stops an idle machine and starts
      it again on the next request (Fly's <code>auto_stop_machines</code>, Railway's sleep). It weighs about 90 MB, and the build takes
      a second more.
    </p>
    <Code title="Dockerfile">{`
      FROM oven/bun:1.5 AS build
      WORKDIR /app
      COPY . .
      RUN bun install --frozen-lockfile && bunx fk build --compile

      FROM debian:bookworm-slim
      WORKDIR /app
      COPY --from=build /app/dist/server ./server
      RUN mkdir data && chown nobody data
      ENV NODE_ENV=production PORT=3000
      EXPOSE 3000
      USER nobody
      CMD ["./server"]
    `}</Code>
    <p>
      It reads the <code>.env</code> of the folder it runs in, as <code>bun dist/server.js</code> does, and stops the same way on{" "}
      <code>SIGTERM</code>. It runs on the system it was built on (Linux here: build it in the image, as above, not on a Mac). What the
      app writes (uploads, a SQLite file) still goes to the disk, in <code>data/</code> here.
    </p>
  </>
);
