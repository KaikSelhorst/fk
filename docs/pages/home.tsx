// The front page.
import { A } from "fk/router";
import { Code } from "../code";

const Stat = (p: { value: string; label: string; detail: string }) => (
  <div class="stat">
    <b>{p.value}</b>
    <span>{p.label}</span>
    <small>{p.detail}</small>
  </div>
);

export const Home = () => (
  <>
    <title>fk · a reactive framework for Bun</title>
    <meta name="description" content="Light, fast and simple: components that run once, rendered on the server and hydrated." />
    <section class="hero">
      <p class="eyebrow">fk · for Bun</p>
      <h1>
        Components that run once.
        <br />
        <span class="accent">Pages that arrive at once.</span>
      </h1>
      <p class="lead">
        A reactive framework with no virtual DOM: every expression keeps up with the signals it reads, on the server and in the browser. The
        smallest bundles, the fastest updates, and one CLI with nothing to configure.
      </p>
      <div class="actions">
        <A href="/docs/quick-start" class="button primary">
          Get started
        </A>
        <A href="/lab" class="button">
          Open the Lab
        </A>
      </div>
    </section>
    <section class="stats">
      <Stat value="2×" label="requests per second" detail="in production: 10,059/s; SvelteKit 4,833, Next.js 566" />
      <Stat value="13.5 kB" label="JavaScript for a page" detail="the same blog; SolidStart 19.1, SvelteKit 34.2, Next.js 136" />
      <Stat value="2.4×" label="faster hydration" detail="than Solid; 3.2× Svelte, 4.6× Vue" />
      <Stat value="17 ms" label="save to page updated" detail="hot components, no reload; SvelteKit 21, Next.js 118" />
    </section>
    <section class="split">
      <div>
        <h2>Write it once</h2>
        <p>
          The same components render on the server, stream to the browser and hydrate there. Data loads once; a <code>&lt;title&gt;</code>{" "}
          anywhere goes to the head.
        </p>
      </div>
      <Code>{`
        const Post = (p: { slug: string }) => {
          const post = resource(() => p.slug, getPost);
          return (
            <article>
              <title>{post.value?.title}</title>
              <h1>{post.value?.title}</h1>
            </article>
          );
        };
      `}</Code>
    </section>
  </>
);
