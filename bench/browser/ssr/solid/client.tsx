// Solid in the browser: hydrate() over the server's markup (compiled hydratable).
import { hydrate } from "solid-js/web";
import { props, start } from "../client-shared";
import { App } from "./page";

start(() => hydrate(() => <App {...props} />, document.getElementById("main")!));
