// The blog's data: an API stand-in, slow on purpose (to show streaming).
export interface Post {
  slug: string;
  title: string;
  summary: string;
  body: string;
}

const POSTS: Post[] = [
  { slug: "signals", title: "Signals, not re-renders", summary: "Why fk components run once.", body: "A component runs once; every expression in its JSX keeps up with the signals it reads." },
  { slug: "server", title: "Rendered on the server", summary: "The same components on both sides.", body: "The server writes the page as strings; the browser takes over its nodes without creating them again." },
  { slug: "streaming", title: "Streaming", summary: "The page at once, the slow parts when they are ready.", body: "A Suspense still waiting shows its fallback; its content follows in the same response." },
];

const later = <T,>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms));

export const listPosts = () => later(50, POSTS.map(({ slug, title, summary }) => ({ slug, title, summary })));
export const getPost = (slug: string) => later(300, POSTS.find((p) => p.slug === slug) ?? null);
