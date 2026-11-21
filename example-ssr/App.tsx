// The blog: the same components rendered on the server (server.tsx) and
// hydrated in the browser (client.tsx).
import { For, resource, Status, Suspense } from "fk";
import { A, Route, Router, params } from "fk/router";
import { getPost, listPosts } from "./data";

const Layout = (p: { children?: any }) => (
  <div class="page">
    <header>
      <A href="/" end>
        fk blog
      </A>
    </header>
    <main>{p.children}</main>
  </div>
);

const Home = () => {
  const posts = resource(listPosts);
  return (
    <>
      <title>fk blog</title>
      <meta name="description" content="Notes on fk, a reactive framework for Bun." />
      <h1>Posts</h1>
      <ul class="posts">
        <For each={posts.value ?? []}>
          {(post: { slug: string; title: string; summary: string }) => (
            <li>
              <A href={`/posts/${post.slug}`}>{post.title}</A>
              <p>{post.summary}</p>
            </li>
          )}
        </For>
      </ul>
    </>
  );
};

const PostBody = () => {
  const p = params<"/posts/[slug]">();
  const post = resource(() => p.value.slug, getPost);
  return (
    <>
      {post.value ? (
        <article>
          <title>{post.value.title} · fk blog</title>
          <meta name="description" content={post.value.summary} />
          <h1>{post.value.title}</h1>
          <p>{post.value.body}</p>
        </article>
      ) : (
        <NotFound />
      )}
    </>
  );
};

// the post's content streams in when it has loaded; the page around it does not wait
const Post = () => (
  <Suspense fallback={<p class="loading">Loading the post…</p>}>
    <PostBody />
  </Suspense>
);

const NotFound = () => (
  <>
    <title>Not found · fk blog</title>
    <Status code={404} />
    <h1>Not found</h1>
    <A href="/">Back to the posts</A>
  </>
);

/** `url`: the request's on the server; in the browser, the page's own. */
export const App = (p: { url?: string }) => (
  <Router url={p.url}>
    <Route component={Layout}>
      <Route path="/" component={Home} />
      <Route path="/posts/[slug]" component={Post} />
      <Route path="/[...rest]" component={NotFound} />
    </Route>
  </Router>
);
