// A guide: /docs/:slug.
import { A } from "fk/router";
import { error, type LoadArgs, type PageProps } from "fk/routes";
import { GUIDES } from "../../pages/guides";

/** A guide by its place in the list, with the links to the one before and after. */
export const GuidePage = (p: { i: number }) => (
  <>
    {() => {
      const i = p.i;
      const { title, Page } = GUIDES[i]!;
      return (
        <>
          <title>{title} · fk</title>
          <Page />
          <nav class="pager">
            {i > 0 ? <A href={`/docs/${GUIDES[i - 1]!.slug}`}>← {GUIDES[i - 1]!.title}</A> : <span />}
            {i < GUIDES.length - 1 ? <A href={`/docs/${GUIDES[i + 1]!.slug}`}>{GUIDES[i + 1]!.title} →</A> : <span />}
          </nav>
        </>
      );
    }}
  </>
);

/** The guide's place: a slug that is none is a 404, for the site's error page. */
export const load = ({ params }: LoadArgs<"/docs/[slug]">) => {
  const i = GUIDES.findIndex((g) => g.slug === params.slug);
  if (i < 0) throw error({ message: "No such guide" }, 404);
  return { i };
};

export default (p: PageProps<typeof load>) => <GuidePage i={p.data.i} />;
