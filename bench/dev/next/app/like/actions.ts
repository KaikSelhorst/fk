"use server";
// A server function (Next.js: a server action), the same in every app of bench/meta/fn.ts
let likes = 0;
export async function like(slug: string) {
  return { slug, likes: ++likes };
}
