// The blog of bench/dev in each framework, styled with CSS modules (bench/meta/css.ts):
// a global stylesheet from the layout, and a module for the layout, the home,
// the post page and the plain page (one the benchmark never opens). Each
// module has the classes the page uses and as many more rules (a real page's
// CSS: ~4 kB each), so what a page downloads that it does not use shows.
// apply() writes them into the apps and returns what puts them back.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { FW } from "../dev/frameworks";

/** The color a post's title has: the benchmark waits for it after a navigation. */
export const TITLE_COLOR = "rgb(200, 30, 60)";
/** The home's heading color, and the one a save in development changes it to. */
export const HEADING_COLOR = "rgb(20, 90, 160)";
export const HEADING_SAVED = "rgb(160, 20, 90)";

/** A module: the classes the page uses, then `fill` rules of its own (deterministic). */
function module(name: string, used: Record<string, string>, fill = 60): string {
  let css = "";
  for (const [cls, body] of Object.entries(used)) css += `.${cls} { ${body} }\n`;
  for (let i = 0; i < fill; i++) {
    const h = (i * 37 + name.length * 11) % 360;
    css += `.${name}-extra-${i} { color: hsl(${h} 50% 40%); padding: ${i % 7}px ${i % 5}px; margin-block: ${i % 3}rem; border: 1px solid hsl(${h} 30% 80%) }\n`;
    if (i % 4 === 0) css += `.${name}-extra-${i}:hover { background: hsl(${h} 60% 95%) }\n`;
  }
  return css;
}

const GLOBAL = `*, *::before, *::after { box-sizing: border-box }
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; color: #222; background: #fafafa }
a { color: inherit }
h1, h2, p { margin-block: 0 0.5em }
`;
const LAYOUT = module("layout", { page: "max-width: 720px; margin: 0 auto; padding: 1rem", header: "display: flex; gap: 1rem; border-bottom: 1px solid #ddd; padding-block: 0.5rem", main: "padding-block: 1rem" }, 30);
const HOME = (heading: string) =>
  module("home", { heading: `color: ${heading}; font-size: 2rem`, list: "list-style: none; padding: 0; display: grid; gap: 1rem", item: "padding: 1rem; border-radius: 8px; background: white", summary: "color: #555" });
const POST = module("post", { article: "padding: 1rem; background: white; border-radius: 8px", title: `color: ${TITLE_COLOR}; font-size: 2.25rem`, body: "line-height: 1.7" });
const PLAIN = module("plain", { wrap: "padding: 2rem; outline: 2px dashed #aaa" });

type Edit = [file: string, from: string, to: string];
interface App {
  /** new files: path → content */
  files: Record<string, string>;
  /** each file edited: the text replaced (it must be there once) */
  edits: Edit[];
  /** the home's module, for the save in development */
  homeModule: string;
}

const css = (dir: string): Record<string, string> => ({
  [`${dir}/global.css`]: GLOBAL,
  [`${dir}/layout.module.css`]: LAYOUT,
  [`${dir}/home.module.css`]: HOME(HEADING_COLOR),
  [`${dir}/post.module.css`]: POST,
  [`${dir}/plain.module.css`]: PLAIN,
});

export const APPS: Record<string, App> = {
  fk: {
    files: css("styles"),
    homeModule: "styles/home.module.css",
    edits: [
      ["routes/layout.tsx", "export default", 'import "../styles/global.css";\nimport s from "../styles/layout.module.css";\n\nexport default'],
      ["routes/layout.tsx", '<div class="page">', "<div class={s.page}>"],
      ["routes/layout.tsx", "<header>", "<header class={s.header}>"],
      ["routes/layout.tsx", "<main>", "<main class={s.main}>"],
      ["routes/index.tsx", 'import { listPosts } from "../data";', 'import { listPosts } from "../data";\nimport s from "../styles/home.module.css";'],
      ["routes/index.tsx", "<h1>Posts</h1>", "<h1 class={s.heading}>Posts</h1>"],
      ["routes/index.tsx", '<ul class="posts">', '<ul class={`posts ${s.list}`}>'],
      ["routes/index.tsx", "<li>", "<li class={s.item}>"],
      ["routes/index.tsx", "<p>{post.summary}</p>", "<p class={s.summary}>{post.summary}</p>"],
      ["routes/posts/[slug].tsx", 'import { getPost } from "../../data";', 'import { getPost } from "../../data";\nimport s from "../../styles/post.module.css";'],
      ["routes/posts/[slug].tsx", "<article>", "<article class={s.article}>"],
      ["routes/posts/[slug].tsx", "<h1>{p.data.title}</h1>", "<h1 class={s.title}>{p.data.title}</h1>"],
      ["routes/posts/[slug].tsx", "<p>{p.data.body}</p>", "<p class={s.body}>{p.data.body}</p>"],
      ["routes/plain.tsx", 'import { signal } from "fk";', 'import { signal } from "fk";\nimport s from "../styles/plain.module.css";'],
      ["routes/plain.tsx", "<h1>Like</h1>", "<h1 class={s.wrap}>Like</h1>"],
    ],
  },
  next: {
    files: css("styles"),
    homeModule: "styles/home.module.css",
    edits: [
      ["app/layout.tsx", "export default", 'import "../styles/global.css";\nimport s from "../styles/layout.module.css";\n\nexport default'],
      ["app/layout.tsx", '<div className="page">', "<div className={s.page}>"],
      ["app/layout.tsx", "<header>", "<header className={s.header}>"],
      ["app/layout.tsx", "<main>", "<main className={s.main}>"],
      ["app/page.tsx", 'import { listPosts } from "../data";', 'import { listPosts } from "../data";\nimport s from "../styles/home.module.css";'],
      ["app/page.tsx", "<h1>Posts</h1>", "<h1 className={s.heading}>Posts</h1>"],
      ["app/page.tsx", '<ul className="posts">', '<ul className={`posts ${s.list}`}>'],
      ["app/page.tsx", "<li key={p.slug}>", "<li key={p.slug} className={s.item}>"],
      ["app/page.tsx", "<p>{p.summary}</p>", "<p className={s.summary}>{p.summary}</p>"],
      ["app/posts/[slug]/page.tsx", 'import { getPost } from "../../../data";', 'import { getPost } from "../../../data";\nimport s from "../../../styles/post.module.css";'],
      ["app/posts/[slug]/page.tsx", "<article>", "<article className={s.article}>"],
      ["app/posts/[slug]/page.tsx", "<h1>{p.title}</h1>", "<h1 className={s.title}>{p.title}</h1>"],
      ["app/posts/[slug]/page.tsx", "<p>{p.body}</p>", "<p className={s.body}>{p.body}</p>"],
      ["app/plain/page.tsx", "", 'import "../../styles/plain.module.css";\n'],
    ],
  },
  sveltekit: {
    files: css("src/styles"),
    homeModule: "src/styles/home.module.css",
    edits: [
      ["src/routes/+layout.svelte", "let { children } = $props();", 'import "../styles/global.css";\n  import s from "../styles/layout.module.css";\n  let { children } = $props();'],
      ["src/routes/+layout.svelte", '<div class="page">', "<div class={s.page}>"],
      ["src/routes/+layout.svelte", "<header>", "<header class={s.header}>"],
      ["src/routes/+layout.svelte", "<main>", "<main class={s.main}>"],
      ["src/routes/+page.svelte", "let { data } = $props();", 'import s from "../styles/home.module.css";\n  let { data } = $props();'],
      ["src/routes/+page.svelte", "<h1>Posts</h1>", "<h1 class={s.heading}>Posts</h1>"],
      ["src/routes/+page.svelte", '<ul class="posts">', '<ul class="posts {s.list}">'],
      ["src/routes/+page.svelte", "<li>", "<li class={s.item}>"],
      ["src/routes/+page.svelte", "<p>{p.summary}</p>", "<p class={s.summary}>{p.summary}</p>"],
      ["src/routes/posts/[slug]/+page.svelte", "let { data } = $props();", 'import s from "../../../styles/post.module.css";\n  let { data } = $props();'],
      ["src/routes/posts/[slug]/+page.svelte", "<article><h1>{p.title}</h1><p>{p.body}</p></article>", "<article class={s.article}><h1 class={s.title}>{p.title}</h1><p class={s.body}>{p.body}</p></article>"],
      ["src/routes/plain/+page.svelte", '<script lang="ts">', '<script lang="ts">\n  import "../../styles/plain.module.css";'],
    ],
  },
  nuxt: {
    files: css("app/styles"),
    homeModule: "app/styles/home.module.css",
    edits: [
      ["app/app.vue", "<template>", '<script setup lang="ts">\nimport "~/styles/global.css";\nimport s from "~/styles/layout.module.css";\n</script>\n\n<template>'],
      ["app/app.vue", '<div class="page">', '<div :class="s.page">'],
      ["app/app.vue", "<header>", '<header :class="s.header">'],
      ["app/app.vue", "<main>", '<main :class="s.main">'],
      ["app/pages/index.vue", 'import { listPosts } from "~/data";', 'import { listPosts } from "~/data";\nimport s from "~/styles/home.module.css";'],
      ["app/pages/index.vue", "<h1>Posts</h1>", '<h1 :class="s.heading">Posts</h1>'],
      ["app/pages/index.vue", '<ul class="posts">', '<ul :class="[\'posts\', s.list]">'],
      ["app/pages/index.vue", '<li v-for="p in posts" :key="p.slug">', '<li v-for="p in posts" :key="p.slug" :class="s.item">'],
      ["app/pages/index.vue", "<p>{{ p.summary }}</p>", '<p :class="s.summary">{{ p.summary }}</p>'],
      ["app/pages/posts/[slug].vue", 'import { getPost } from "~/data";', 'import { getPost } from "~/data";\nimport s from "~/styles/post.module.css";'],
      ["app/pages/posts/[slug].vue", '<article v-if="post"><h1>{{ post.title }}</h1><p>{{ post.body }}</p></article>', '<article v-if="post" :class="s.article"><h1 :class="s.title">{{ post.title }}</h1><p :class="s.body">{{ post.body }}</p></article>'],
      ["app/pages/plain.vue", '<script setup lang="ts">', '<script setup lang="ts">\nimport "~/styles/plain.module.css";'],
    ],
  },
  solidstart: {
    files: css("src/styles"),
    homeModule: "src/styles/home.module.css",
    edits: [
      ["src/app.tsx", 'import { Suspense } from "solid-js";', 'import { Suspense } from "solid-js";\nimport "./styles/global.css";\nimport s from "./styles/layout.module.css";'],
      ["src/app.tsx", '<div class="page">', "<div class={s.page}>"],
      ["src/app.tsx", "<header>", "<header class={s.header}>"],
      ["src/app.tsx", "<main>", "<main class={s.main}>"],
      ["src/routes/index.tsx", 'import { listPosts } from "../data";', 'import { listPosts } from "../data";\nimport s from "../styles/home.module.css";'],
      ["src/routes/index.tsx", "<h1>Posts</h1>", "<h1 class={s.heading}>Posts</h1>"],
      ["src/routes/index.tsx", '<ul class="posts">', '<ul class={`posts ${s.list}`}>'],
      ["src/routes/index.tsx", "<li>", "<li class={s.item}>"],
      ["src/routes/index.tsx", "<p>{p.summary}</p>", "<p class={s.summary}>{p.summary}</p>"],
      ["src/routes/posts/[slug].tsx", 'import { getPost } from "../../data";', 'import { getPost } from "../../data";\nimport s from "../../styles/post.module.css";'],
      ["src/routes/posts/[slug].tsx", "<article>", "<article class={s.article}>"],
      ["src/routes/posts/[slug].tsx", "<h1>{p().title}</h1>", "<h1 class={s.title}>{p().title}</h1>"],
      ["src/routes/posts/[slug].tsx", "<p>{p().body}</p>", "<p class={s.body}>{p().body}</p>"],
      ["src/routes/plain.tsx", 'import { createSignal } from "solid-js";', 'import { createSignal } from "solid-js";\nimport "../styles/plain.module.css";'],
    ],
  },
};

/** The home's module with the heading's color changed (the save in development). */
export const homeSaved = () => HOME(HEADING_SAVED);

/** Writes the CSS into `name`'s app; the function returned puts the app back as it was. */
export function apply(name: string): () => void {
  const app = APPS[name]!;
  const dir = FW[name]!.dir;
  const originals = new Map<string, string>();
  const created: string[] = [];
  const restore = () => {
    for (const [f, text] of originals) writeFileSync(f, text);
    for (const f of created) rmSync(f, { recursive: true, force: true });
    originals.clear();
    created.length = 0;
  };
  try {
    for (const [f, text] of Object.entries(app.files)) {
      const path = join(dir, f);
      if (existsSync(path)) throw new Error(`${name}: ${f} exists already (a run that did not end?)`);
      // the styles' folder, new: removed with them
      if (!existsSync(dirname(path))) {
        mkdirSync(dirname(path));
        created.push(dirname(path));
      }
      created.push(path);
      writeFileSync(path, text);
    }
    for (const [f, from, to] of app.edits) {
      const path = join(dir, f);
      const now = readFileSync(path, "utf8");
      if (!originals.has(path)) originals.set(path, now);
      if (from === "") {
        writeFileSync(path, to + now);
        continue;
      }
      if (now.split(from).length !== 2) throw new Error(`${name}: ${f} does not have ${JSON.stringify(from)} once`);
      writeFileSync(path, now.replace(from, to));
    }
  } catch (e) {
    restore();
    throw e;
  }
  return restore;
}
