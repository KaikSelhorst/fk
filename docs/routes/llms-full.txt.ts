// /llms-full.txt: every guide as Markdown in one file, in the sidebar's order, for an AI assistant
// to read whole (see /docs/ai/docs). Written once by the build.
import { prerender } from "fk/routes";
import { guideMarkdown } from "../guide-pages";
import { GUIDES } from "../guides";

export const paths = prerender();

export const GET = async () => {
  const parts = await Promise.all(GUIDES.map(guideMarkdown));
  return new Response(parts.join("\n---\n\n"), { headers: { "content-type": "text/plain; charset=utf-8" } });
};
