// fk dev docs/server.tsx · fk build docs/server.tsx && bun docs/dist/server.js
import { renderToResponse } from "fk/server";
import { App } from "./App";

export default (request: Request) =>
  renderToResponse(() => <App url={request.url} />, {
    request,
    lang: "en",
    head: '<link rel="stylesheet" href="/style.css">',
  });
