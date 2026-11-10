// fk in the browser: hydrate() over the server's markup.
import { hydrate } from "fk";
import { props, start } from "../client-shared";
import { App } from "./page";

start(() => hydrate(() => <App {...props} />, document.getElementById("main")!));
