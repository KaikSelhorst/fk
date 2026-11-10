// The docs in the browser: take over the page the server rendered.
import { hydrate } from "fk";
import { App } from "./App";

hydrate(() => <App />);
