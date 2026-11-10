// fk: renderToString (fk/server), built with the fk plugin's ssr option.
import { renderToStream, renderToString } from "fk/server";
import type { PageProps } from "../shared";
import { App } from "./page";

export const render = (props: PageProps) => renderToString(() => <App {...props} />);

/** The page as a stream (renderToStream). */
export const stream = (props: PageProps) => renderToStream(() => <App {...props} />);
