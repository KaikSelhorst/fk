// Solid: renderToString (solid-js/web), compiled with babel-preset-solid for SSR, hydratable.
import { renderToString } from "solid-js/web";
import type { PageProps } from "../shared";
import { App } from "./page";

export const render = (props: PageProps) => renderToString(() => <App {...props} />);

/** What Solid's hydration needs in the page's head (its documented setup). */
export { generateHydrationScript as head } from "solid-js/web";
