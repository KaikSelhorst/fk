// The front page.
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
        <a href="/docs/quick-start" class="button primary">
          Get started
        </a>
        <a href="/lab" class="button">
          Open the Lab
        </a>
      </div>
    </section>
    <section class="stats">
      <Stat value="1.9×" label="requests per second" detail="in production: 9,255/s; SvelteKit 4,994, Next.js 573" />
      <Stat value="15.1 kB" label="JavaScript for a page" detail="the same blog; SolidStart 19.7, SvelteKit 35.4, Next.js 137" />
      <Stat value="2.3×" label="faster hydration" detail="than Solid; 2.9× Svelte, 4.2× Vue" />
      <Stat value="10 ms" label="save to page updated" detail="hot components, no reload; SvelteKit 18, Next.js 117" />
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
