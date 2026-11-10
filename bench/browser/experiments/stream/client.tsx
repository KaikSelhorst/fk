import { hydrate } from "fk";
import { App } from "./app";

hydrate(() => <App />);
(window as any).hydrated = true;
