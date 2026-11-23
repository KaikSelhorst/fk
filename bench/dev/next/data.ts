// The data, slow on purpose (the same in every app of bench/dev and bench/meta).
export interface Post { slug: string; title: string; summary: string; body: string }
const POSTS: Post[] = [
  { slug: "signals", title: "Signals, not re-renders", summary: "Why components run once.", body: "A component runs once." },
  { slug: "server", title: "Rendered on the server", summary: "The same components on both sides.", body: "The server writes the page." },
  { slug: "streaming", title: "Streaming", summary: "The page at once, the slow parts later.", body: "A boundary shows its fallback." },
];
// BENCH_DELAY scales the delays (0: none, as bench/meta measures the frameworks
// themselves); in the browser, window.__BENCH_DELAY (every app asks its
// server for a page's data: none reads this module in the browser)
const g = globalThis as any;
const SCALE = Number(g.process?.env?.BENCH_DELAY ?? g.__BENCH_DELAY ?? 1);
const later = <T,>(ms: number, value: T) => (ms * SCALE === 0 ? Promise.resolve(value) : new Promise<T>((r) => setTimeout(() => r(value), ms * SCALE)));
export const listPosts = () => later(50, POSTS.map(({ slug, title, summary }) => ({ slug, title, summary })));
export const getPost = (slug: string) => later(300, POSTS.find((p) => p.slug === slug) ?? null);

