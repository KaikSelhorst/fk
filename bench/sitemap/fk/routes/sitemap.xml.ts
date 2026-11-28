// fk's documented way: sitemap() from the pages fk knows, the app's posts added
// (run.ts adds `export const paths = prerender()` for the "built once" case, as the guide shows)
import { pages, sitemap } from "fk/routes";
import { posts, SITE } from "../data";

export const GET = async () => sitemap(SITE, [...(await pages()), ...posts.map((p) => ({ path: `/posts/${p.slug}`, lastmod: p.updated }))]);
