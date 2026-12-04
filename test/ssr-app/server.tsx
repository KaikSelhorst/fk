// The server: `fk dev server.tsx` in development, `fk build server.tsx`
// then `bun dist/server.js` in production. Its default export answers a
// request; the CLI serves the client (client.tsx) and public/.
import { renderToResponse } from "fk/server";
import { App } from "./App";

export default (request: Request) =>
  renderToResponse(() => <App url={request.url} />, {
    request,
    lang: "en",
    head: '<link rel="stylesheet" href="/style.css">',
  });
