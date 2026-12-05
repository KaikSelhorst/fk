// The guides, in the order of the sidebar and of each one's previous and next links: each is
// a route file of its own (routes/docs/<slug>.tsx, or <slug>/index.tsx), so a page loads its own guide's code only.

export interface Guide {
  slug: string;
  title: string;
  section: string;
  /** the page's <title>, when the sidebar's is too short for it ("Overview" under Deploy) */
  head?: string;
  /** the page's <meta name="description">: what a search result shows under its title */
  description: string;
}

export const GUIDES: Guide[] = [
  { slug: "introduction", title: "Introduction", section: "Start", description: "fk is a reactive web framework for Bun: components run once, only what a signal changes is updated, no virtual DOM. Light, fast and simple, measured." },
  { slug: "installation", title: "Installation", section: "Start", description: "Install fk with Bun, set up TypeScript's JSX for it, and render a first component in the browser." },
  { slug: "quick-start", title: "Quick start", section: "Start", description: "A first fk app: a routes/ folder where each file is a page, rendered on the server and hydrated in the browser, with nothing to configure." },
  { slug: "reactivity", title: "Reactivity", section: "Core", description: "Signals, memos and effects in fk: read .value in JSX and only that text, attribute or branch updates when the value changes." },
  { slug: "stores", title: "Stores", section: "Core", description: "store() makes an object or an array reactive per property: write it as usual, and only what read that property updates." },
  { slug: "components", title: "Components", section: "Core", description: "fk components are functions that run once, with props that stay live, even destructured, and children, refs and context." },
  { slug: "control-flow", title: "Control flow", section: "Core", description: "Conditions, branches and switches in fk's JSX: a ternary or && creates only the branch that shows and keeps it while it shows." },
  { slug: "lists", title: "Lists", section: "Core", description: "Lists in fk are a .map(): rows moved with the fewest moves when the list changes, keyed or by index, and virtual lists for thousands of rows." },
  { slug: "head", title: "Head and status", section: "Core", description: "Set the page's <title>, <meta>, <link> and <html lang> from any component, on the server and in the browser, and the response's status." },
  { slug: "styles", title: "Styles", section: "Styling", description: "Styling fk components: imported CSS, CSS modules with class names unique to their file, and only the CSS a page uses." },
  { slug: "fonts", title: "Fonts", section: "Styling", description: "Web fonts in fk with CSS's own @font-face: fk build makes each a file, fits a fallback so text does not jump, and preloads it." },
  { slug: "animations", title: "Animations", section: "Styling", description: "Animate elements as they enter and leave with fk/animate's presets or any library, and transitions between pages." },
  { slug: "sound", title: "Sound", section: "Styling", description: "fk/sound gives an interface sound cues as notes of one scale, named once as data, each played by a function." },
  { slug: "file-routing", title: "File routing", section: "Routing", description: "File-based routing in fk: each file in routes/ is a page or an endpoint, with layouts, parameters and nested folders." },
  { slug: "navigation", title: "Navigation", section: "Routing", description: "Links, navigate(), the location and its parameters in fk, the same with routes/ or with a router of your own." },
  { slug: "typed-routes", title: "Typed routes", section: "Routing", description: "Typed routes in fk: links, navigate, loads and API calls checked against routes/, so a renamed file is a type error everywhere." },
  { slug: "error-pages", title: "Error pages", section: "Routing", description: "error.tsx shows when a route below it fails, inside the layouts around it, with the response's status, on a first load and in a navigation." },
  { slug: "static-pages", title: "Static pages", section: "Routing", description: "Prerender pages that change with a deploy, not with each visitor: fk build writes them to files, and the sitemap lists them." },
  { slug: "async", title: "Async data", section: "Data", description: "Async data in fk: a resource is a signal that loads, with live loading and error states, and Suspense shows a fallback while it waits." },
  { slug: "data", title: "Loading data", section: "Data", description: "Four ways to get data in fk, one job each: a route's load, a resource, a server function and an API route, picked by who asks and when." },
  { slug: "server-functions", title: "Server functions", section: "Data", description: "Server functions in fk: server(fn) runs on the server and is called from the browser as written, typed end to end, with none of its code shipped." },
  { slug: "forms", title: "Forms and validation", section: "Data", description: "Forms in fk: a server function takes a form with or without JavaScript, a schema validates it, and the page shows the result." },
  { slug: "uploads", title: "File uploads", section: "Data", description: "File uploads in fk: a server function takes File objects in its arguments or in a form, with their name, type and bytes." },
  { slug: "server", title: "Server rendering", section: "Server", description: "Server rendering in fk: templates compiled to strings on the server, streamed with Suspense, then hydrated without creating nodes again." },
  { slug: "middleware", title: "Middleware", section: "Server", description: "middleware.ts runs before every request under its folder, its pages, data and endpoints, for guards, redirects, headers and locals." },
  { slug: "sessions", title: "Sessions", section: "Server", description: "Sessions in fk: session() keeps who a request is between requests, in a sealed cookie or in a store, read and written like cookies()." },
  { slug: "api-routes", title: "API routes", section: "Server", description: "API routes in fk: a file in routes/ exporting GET, POST, PUT, PATCH or DELETE answers its path with a Response or JSON." },
  { slug: "websockets", title: "WebSockets", section: "Server", description: "WebSockets in fk: a route that exports socket takes connections at its path, with rooms, subscribe and publish." },
  { slug: "environment", title: "Environment variables", section: "Server", description: "Environment variables in fk: process.env on the server, .env files loaded by Bun, and only PUBLIC_ variables in the browser." },
  { slug: "i18n", title: "Internationalization", section: "App-wide", description: "Internationalization in fk: locales in the URL, typed messages loaded per page, hreflang, <html lang> and Intl for plurals, numbers and dates." },
  { slug: "router", title: "Router", section: "Without routes/", description: "fk's router without routes/: routes declared in the app, the most specific wins, nested routes as layouts that stay mounted." },
  { slug: "own-server", title: "Your own server", section: "Without routes/", description: "Render fk pages from a server of your own: a server entry exporting a fetch handler and a client entry that hydrates." },
  { slug: "cli", title: "CLI", section: "Tools", description: "fk's CLI: fk dev to develop, fk build for a server or a static site, their options, and what the build does for speed." },
  { slug: "hot-components", title: "Hot components", section: "Tools", description: "Hot components in fk dev: a saved component updates in place, the rest of the page and its state stay, with no reload." },
  { slug: "ai", title: "AI assistants", section: "AI", head: "fk with AI assistants", description: "fk's docs for AI assistants: llms.txt, llms-full.txt and every guide as Markdown, what to put in CLAUDE.md or AGENTS.md, and what assistants get wrong." },
  { slug: "deploy", title: "Overview", section: "Deploy", head: "Deploy", description: "Deploy an fk app: a Bun server in a container, a Cloudflare Worker, or a static site for any host." },
  { slug: "deploy/docker", title: "Docker", section: "Deploy", head: "Deploy with Docker", description: "Deploy an fk app with Docker: the built server runs on Bun, with a Dockerfile, its variables and a graceful shutdown." },
  { slug: "deploy/fly", title: "Fly.io", section: "Deploy", head: "Deploy to Fly.io", description: "Deploy an fk app to Fly.io: its container built from the repository's Dockerfile, with fly.toml." },
  { slug: "deploy/railway", title: "Railway", section: "Deploy", head: "Deploy to Railway", description: "Deploy an fk app to Railway: the repository's Dockerfile built and run at each push, on the port Railway sets." },
  { slug: "deploy/render", title: "Render", section: "Deploy", head: "Deploy to Render", description: "Deploy an fk app to Render: a web service with the Docker runtime, created from a render.yaml blueprint." },
  { slug: "deploy/cloudflare", title: "Cloudflare", section: "Deploy", head: "Deploy to Cloudflare Workers", description: "Deploy an fk app to Cloudflare Workers with fk build --target cloudflare: server rendering, sessions and WebSockets in Durable Objects." },
  { slug: "deploy/static", title: "Static sites", section: "Deploy", head: "Deploy a static site", description: "Build an fk app as a static site with fk build --static, for any host, and serve it under a base path." },
  { slug: "deploy/github-pages", title: "GitHub Pages", section: "Deploy", head: "Deploy to GitHub Pages", description: "Deploy an fk static site to GitHub Pages with a GitHub Actions workflow and the repository's name as its base." },
  { slug: "deploy/gitlab-pages", title: "GitLab Pages", section: "Deploy", head: "Deploy to GitLab Pages", description: "Deploy an fk static site to GitLab Pages with a .gitlab-ci.yml pages job and the project's name as its base." },
  { slug: "deploy/codeberg-pages", title: "Codeberg Pages", section: "Deploy", head: "Deploy to Codeberg Pages", description: "Deploy an fk static site to Codeberg Pages: built with the repository's name as its base, pushed as the pages branch." },
  { slug: "deploy/vercel", title: "Vercel", section: "Deploy", head: "Deploy to Vercel", description: "Deploy an fk static site to Vercel: a vercel.json with clean URLs, built with Bun at each push." },
  { slug: "compiler", title: "Compiler", section: "Going further", description: "fk's JSX compiler: static HTML parsed once and cloned as templates, only the dynamic parts wired, every expression kept live." },
  { slug: "security", title: "Security", section: "Going further", description: "Security in fk: what it does with values an attacker may control (escaping, javascript: URLs, secrets, cookies, redirects) and what is left to the app." },
];
