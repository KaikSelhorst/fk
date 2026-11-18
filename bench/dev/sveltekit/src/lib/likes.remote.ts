// A server function (SvelteKit: a remote command), the same in every app of bench/meta/fn.ts
import { command } from "$app/server";
let likes = 0;
export const like = command("unchecked", async (slug: string) => ({ slug, likes: ++likes }));
