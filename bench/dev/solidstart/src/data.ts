// The data, slow on purpose (the same in every app of bench/dev).
export interface Post { slug: string; title: string; summary: string; body: string }
const POSTS: Post[] = [
  { slug: "signals", title: "Signals, not re-renders", summary: "Why components run once.", body: "A component runs once." },
  { slug: "server", title: "Rendered on the server", summary: "The same components on both sides.", body: "The server writes the page." },
  { slug: "streaming", title: "Streaming", summary: "The page at once, the slow parts later.", body: "A boundary shows its fallback." },
];
const later = <T,>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms));
export const listPosts = () => later(50, POSTS.map(({ slug, title, summary }) => ({ slug, title, summary })));
export const getPost = (slug: string) => later(300, POSTS.find((p) => p.slug === slug) ?? null);

