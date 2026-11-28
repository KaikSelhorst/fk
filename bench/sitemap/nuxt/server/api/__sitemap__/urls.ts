// @nuxtjs/sitemap's documented way for dynamic URLs: a source endpoint (its pages are found by the module)
import { posts } from "../../../data";

export default defineSitemapEventHandler(() => posts.map((p) => ({ loc: `/posts/${p.slug}`, lastmod: p.updated })));
