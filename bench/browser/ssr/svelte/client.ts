// Svelte 5 in the browser: hydrate() over the server's markup.
import { hydrate } from "svelte";
import { props, start } from "../client-shared";
import App from "./App.svelte";

start(() => hydrate(App, { target: document.getElementById("main")!, props }));
