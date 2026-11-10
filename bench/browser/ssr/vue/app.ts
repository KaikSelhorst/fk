// Vue: renderToString (vue/server-renderer), SFCs compiled for SSR.
import { createSSRApp } from "vue";
import { renderToString, renderToWebStream } from "vue/server-renderer";
import type { PageProps } from "../shared";
import App from "./App.vue";

export const render = (props: PageProps) => renderToString(createSSRApp(App, props as any));

/** The page as a stream (renderToWebStream). */
export const stream = (props: PageProps) => renderToWebStream(createSSRApp(App, props as any));
