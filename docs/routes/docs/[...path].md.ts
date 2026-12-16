// /docs/<guide>.md: a guide as Markdown, for AI assistants (see /docs/ai/docs), each written once by the build.
import { error, prerender, type LoadArgs } from "fk/routes";
import { guideMarkdown } from "../../guide-pages";
import { GUIDES } from "../../guides";

export const paths = prerender(() => GUIDES.map((g) => ({ path: g.slug })));

export const GET = async ({ params }: LoadArgs<"/docs/[...path].md">) => {
  const guide = GUIDES.find((g) => g.slug === params.path);
  if (guide === undefined) return error({ message: `No guide at /docs/${params.path}` }, 404);
  return new Response(await guideMarkdown(guide), { headers: { "content-type": "text/markdown; charset=utf-8" } });
};
