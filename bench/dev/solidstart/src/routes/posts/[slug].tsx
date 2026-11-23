import { createAsync, query, useParams, type RouteDefinition } from "@solidjs/router";
import { Show, Suspense } from "solid-js";
import { getPost } from "../../data";

// from the server (a server function), as every app of the benchmarks: a page's data lives there
const post = query(async (slug: string) => {
  "use server";
  return getPost(slug);
}, "post");

export const route = { preload: ({ params }) => post(params.slug!) } satisfies RouteDefinition;

export default function Post() {
  const params = useParams();
  const data = createAsync(() => post(params.slug!));
  return (
    <Suspense fallback={<p>Loading the post…</p>}>
      <Show when={data()} fallback={<h1>Not found</h1>}>
        {(p) => (
          <article>
            <h1>{p().title}</h1>
            <p>{p().body}</p>
          </article>
        )}
      </Show>
    </Suspense>
  );
}
