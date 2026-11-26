// A guide: /docs/:slug.
import { error, prerender, type LoadArgs, type PageProps } from "fk/routes";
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
            {i > 0 && (
              <a href={`/docs/${GUIDES[i - 1]!.slug}`}>
                <small>← Previous</small>
                {GUIDES[i - 1]!.title}
              </a>
            )}
            {i < GUIDES.length - 1 && (
              <a class="next" href={`/docs/${GUIDES[i + 1]!.slug}`}>
                <small>Next →</small>
                {GUIDES[i + 1]!.title}
              </a>
            )}
          </nav>
        </>
      );
    }}
  </>
);

/** The guide's place: a slug that is none is a 404, for the site's error page. */
/** Each guide a file (fk build, and --static for a static host): the list is all there is. */
export const paths = prerender<"/docs/[slug]">(() => GUIDES.map((g) => ({ slug: g.slug })), { only: true });

export const load = ({ params }: LoadArgs<"/docs/[slug]">) => {
  const i = GUIDES.findIndex((g) => g.slug === params.slug);
  if (i < 0) throw error({ message: "No such guide" }, 404);
  return { i };
};

export default (p: PageProps<typeof load>) => <GuidePage i={p.data.i} />;
