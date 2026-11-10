// Svelte 5: render (svelte/server), components compiled for the server.
import { render as renderSvelte } from "svelte/server";
import type { PageProps } from "../shared";
import App from "./App.svelte";

export const render = (props: PageProps) => renderSvelte(App, { props }).body;
