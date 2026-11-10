/** @jsxImportSource react */
// React: renderToString (react-dom/server).
import { renderToReadableStream, renderToString } from "react-dom/server";
import type { PageProps } from "../shared";
import { App } from "./page";

export const render = (props: PageProps) => renderToString(<App {...props} />);

/** The page as a stream (renderToReadableStream). */
export const stream = (props: PageProps) => renderToReadableStream(<App {...props} />);
