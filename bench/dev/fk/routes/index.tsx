import { For } from "fk";
import type { PageProps } from "fk/routes";
import { listPosts } from "../data";

export const load = () => listPosts();

export default (p: PageProps<typeof load>) => (
  <>
    <title>blog</title>
    <h1>Posts</h1>
    <ul class="posts">
      <For each={p.data}>
        {(post: { slug: string; title: string; summary: string }) => (
          <li>
            <a href={`/posts/${post.slug}`}>{post.title}</a>
            <p>{post.summary}</p>
          </li>
        )}
      </For>
    </ul>
  </>
);
