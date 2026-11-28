// The posts every app lists in its sitemap: SITEMAP_URLS of them (1,000 by
// default), each with the day it changed. The same list in every app.
const n = Number(process.env.SITEMAP_URLS ?? 1000);
export const SITE = "https://acme.example";
export const posts = Array.from({ length: n }, (_, i) => ({ slug: `post-number-${i}`, updated: new Date(Date.UTC(2026, 0, 1) + i * 60000) }));
