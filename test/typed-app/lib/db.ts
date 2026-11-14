export const db = {
  post: async (slug: string) => ({ slug, title: "Signals", likes: 3, at: new Date(0) }),
  like: async (slug: string) => ({ slug, likes: 4 }),
};
export const sessions = { get: async (request: Request) => (request.headers.get("cookie")?.includes("user=") ? { id: 1 } : null) };
