/** @jsxImportSource react */
// React: renderToString (react-dom/server).
import { renderToString } from "react-dom/server";
import type { PageProps } from "../shared";
import { App } from "./page";

export const render = (props: PageProps) => renderToString(<App {...props} />);
