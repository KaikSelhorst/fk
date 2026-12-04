// The browser: takes over the page the server rendered.
import { hydrate } from "fk";
import { App } from "./App";

hydrate(() => <App />);
