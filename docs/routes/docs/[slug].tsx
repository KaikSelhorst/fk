// A guide: /docs/:slug.
import { Status } from "fk";
import { A } from "fk/router";
import { GUIDES } from "../../pages/guides";

/** A guide by its slug, with the links to the one before and after. */
export const GuidePage = (p: { slug: string }) => {
  const at = () => GUIDES.findIndex((g) => g.slug === p.slug);
  return (
    <>
      {() => {
        const i = at();
        if (i < 0)
          return (
            <>
              <title>Not found · fk</title>
              <Status code={404} />
              <h1>No such guide</h1>
            </>
          );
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
};

export default (p: { params: { slug?: string } }) => <GuidePage slug={p.params.slug ?? ""} />;
