// /llms.txt: the docs for AI assistants (llmstxt.org): what fk is, and every guide as Markdown
// with what it covers. Written once by the build. See /docs/ai/docs.
import { prerender } from "fk/routes";
import { descriptionOf } from "../guide-pages";
import { GUIDES } from "../guides";
import { SITE } from "../pages/seo";

export const paths = prerender();

export const GET = () => {
  const sections = [...new Set(GUIDES.map((g) => g.section))];
  const text =
    "# fk\n\n" +
    "> fk is a reactive web framework for Bun: components run once, and only what a signal changes is updated, with no virtual DOM. " +
    "An app is a routes/ folder (pages rendered on the server and hydrated, layouts, loads, server functions, endpoints, middleware, " +
    "sessions, WebSockets), built with one CLI (fk dev, fk build) for a Bun server, a Cloudflare Worker or a static site.\n\n" +
    "Each guide below is Markdown. All of them in one file: " + SITE + "/llms-full.txt. " +
    "The whole API in short, the rules assistants get wrong first, to keep in context: " + SITE + "/llms-small.txt\n\n" +
    sections
      .map((s) => `## ${s}\n\n` + GUIDES.filter((g) => g.section === s).map((g) => `- [${g.head ?? g.title}](${SITE}/docs/${g.slug}.md): ${descriptionOf(g)}`).join("\n"))
      .join("\n\n") +
    "\n";
  return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
};
