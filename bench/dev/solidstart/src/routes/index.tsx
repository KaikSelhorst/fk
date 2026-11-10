import { A, createAsync } from "@solidjs/router";
import { For } from "solid-js";
import { listPosts } from "../data";

export default function Home() {
  const posts = createAsync(() => listPosts());
  return (
    <>
      <title>blog</title>
      <h1>Posts</h1>
      <ul class="posts">
        <For each={posts()}>
          {(p) => (
            <li>
              <A href={`/posts/${p.slug}`}>{p.title}</A>
              <p>{p.summary}</p>
            </li>
          )}
        </For>
      </ul>
    </>
  );
}
