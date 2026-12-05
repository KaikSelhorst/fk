// A guide's page: its title, its content, and the links to the guide before and after it (docs/guides.ts).
import type { Children } from "fk";
import { GUIDES } from "../guides";
import { Seo } from "./seo";

export const GuidePage = (p: { slug: string; Page: () => Children }) => {
  const i = GUIDES.findIndex((g) => g.slug === p.slug);
  const guide = GUIDES[i]!;
  const before = GUIDES[i - 1];
  const after = GUIDES[i + 1];
  return (
    <>
      <Seo title={guide.head ?? guide.title} description={guide.description} path={`/docs/${guide.slug}`} />
      <p.Page />
      <nav class="pager">
        {before && (
          <a href={`/docs/${before.slug}`}>
            <small>← Previous</small>
            {before.title}
          </a>
        )}
        {after && (
          <a class="next" href={`/docs/${after.slug}`}>
            <small>Next →</small>
            {after.title}
          </a>
        )}
      </nav>
    </>
  );
};
