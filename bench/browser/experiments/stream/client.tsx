import { hydrate } from "fk";
import { App } from "./app";

hydrate(() => <App />, document.getElementById("app")!);
(window as any).hydrated = true;
