import { For } from "fk";
import type { PageProps } from "fk/routes";
import { db } from "../lib/db";

export const load = () => db.posts();

export default (p: PageProps<typeof load>) => (
  <main>
    <title>Home</title>
    <h1>Posts</h1>
    <ul>
      <For each={p.data}>{(post: { slug: string; title: string }) => <li><a href={`/posts/${post.slug}`}>{post.title}</a></li>}</For>
    </ul>
  </main>
);
