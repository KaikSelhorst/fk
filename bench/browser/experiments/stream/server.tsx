import { renderToStream } from "fk/server";
import { App } from "./app";

export const stream = () => renderToStream(() => <App />, { prefix: '<!doctype html><html><body><div id="app">', suffix: '</div><script type="module" src="/client.js"></script></body></html>' });
