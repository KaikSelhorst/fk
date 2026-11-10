// fk: renderToString (fk/server), built with the fk plugin's ssr option.
import { renderToString } from "fk/server";
import type { PageProps } from "../shared";
import { App } from "./page";

export const render = (props: PageProps) => renderToString(() => <App {...props} />);
