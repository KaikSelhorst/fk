import { renderToResponse } from "fk/server";
import { App } from "./App";

export default (request: Request) => renderToResponse(() => <App />, { request });
