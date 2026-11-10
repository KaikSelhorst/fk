import { createAsync, useParams } from "@solidjs/router";
import { Show, Suspense } from "solid-js";
import { getPost } from "../../data";

export default function Post() {
  const params = useParams();
  const post = createAsync(() => getPost(params.slug!));
  return (
    <Suspense fallback={<p>Loading the post…</p>}>
      <Show when={post()} fallback={<h1>Not found</h1>}>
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
