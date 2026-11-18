// Nuxt has no server functions: an API route called with $fetch (bench/meta/fn.ts)
let likes = 0;
export default defineEventHandler(async (event) => {
  const { slug } = await readBody<{ slug: string }>(event);
  return { slug, likes: ++likes };
});
