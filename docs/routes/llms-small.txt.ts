// /llms-small.txt: the whole API in short (docs/llms-small.md), for an AI assistant to keep in
// context where /llms-full.txt is too long (see /docs/ai/docs). Written once by the build.
import { prerender } from "fk/routes";
import text from "../llms-small.md" with { type: "text" };

export const paths = prerender();

export const GET = () => new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
