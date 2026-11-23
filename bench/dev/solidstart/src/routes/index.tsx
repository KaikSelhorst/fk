import { A, createAsync, query, type RouteDefinition } from "@solidjs/router";
import { For } from "solid-js";
import { listPosts } from "../data";

// from the server (a server function), as every app of the benchmarks: a page's data lives there
const list = query(async () => {
  "use server";
  return listPosts();
}, "posts");

export const route = { preload: () => list() } satisfies RouteDefinition;

export default function Home() {
  const posts = createAsync(() => list());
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
