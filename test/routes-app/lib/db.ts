// Server only: what a load imports. Its secret must never reach the browser's bundle.
export const SECRET = "server-only-db-secret";
const POSTS = [
  { slug: "one", title: "First post", body: "The first." },
  { slug: "two", title: "Second post", body: "The second." },
];
export const db = {
  posts: async () => POSTS.map(({ slug, title }) => ({ slug, title, by: SECRET.length })),
  post: async (slug: string) => POSTS.find((p) => p.slug === slug) ?? null,
};
