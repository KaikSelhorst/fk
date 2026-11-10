import { renderToResponse } from "fk/server";
import { App } from "./app";

export const respond = (request: Request) => renderToResponse(() => <App />, { request, client: "/client.js" });
