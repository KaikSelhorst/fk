// @nuxtjs/sitemap as its docs show: the site's URL, a source for the dynamic posts.
// Each request: its cache off (by default it keeps a sitemap 10 minutes); run.ts's BENCH_ONCE=1: its zeroRuntime, written at the build
// (it takes /sitemap.xml out of nitro.prerender.routes, and prerenders it itself with this option).
export default defineNuxtConfig({
  devtools: { enabled: false },
  telemetry: false,
  compatibilityDate: "2026-01-01",
  modules: ["@nuxtjs/sitemap"],
  site: { url: "https://acme.example" },
  sitemap: { sources: ["/api/__sitemap__/urls"], ...(process.env.BENCH_ONCE === "1" ? { zeroRuntime: true } : { cacheMaxAgeSeconds: 0 }) },
});
