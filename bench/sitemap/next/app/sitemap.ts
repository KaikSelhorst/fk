// Next.js's documented way (app/sitemap.ts): every URL listed, absolute. Static by default
// (built once); run.ts adds `export const dynamic = "force-dynamic"` for the "each request" case.
import type { MetadataRoute } from "next";
import { posts, SITE } from "../data";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE}/` },
    { url: `${SITE}/about` },
    ...posts.map((p) => ({ url: `${SITE}/posts/${p.slug}`, lastModified: p.updated })),
  ];
}
