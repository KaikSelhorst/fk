// The guides, in the order of the sidebar and of each one's previous and next links: each is
// a route file of its own (routes/docs/<slug>.tsx, or <slug>/index.tsx), so a page loads its own guide's code only.
// (Each guide's description is in its own file: every page loads this list, for the sidebar.)

export interface Guide {
  slug: string;
  title: string;
  section: string;
  /** the page's <title>, when the sidebar's is too short for it ("Overview" under Deploy) */
  head?: string;
}

export const GUIDES: Guide[] = [
  { slug: "introduction", title: "Introduction", section: "Start" },
  { slug: "installation", title: "Installation", section: "Start" },
  { slug: "quick-start", title: "Quick start", section: "Start" },
  { slug: "reactivity", title: "Reactivity", section: "Core" },
  { slug: "stores", title: "Stores", section: "Core" },
  { slug: "components", title: "Components", section: "Core" },
  { slug: "control-flow", title: "Control flow", section: "Core" },
  { slug: "lists", title: "Lists", section: "Core" },
  { slug: "head", title: "Head and status", section: "Core" },
  { slug: "styles", title: "Styles", section: "Styling" },
  { slug: "fonts", title: "Fonts", section: "Styling" },
  { slug: "animations", title: "Animations", section: "Styling" },
  { slug: "sound", title: "Sound", section: "Styling" },
  { slug: "file-routing", title: "File routing", section: "Routing" },
  { slug: "navigation", title: "Navigation", section: "Routing" },
  { slug: "typed-routes", title: "Typed routes", section: "Routing" },
  { slug: "error-pages", title: "Error pages", section: "Routing" },
  { slug: "static-pages", title: "Static pages", section: "Routing" },
  { slug: "async", title: "Async data", section: "Data" },
  { slug: "data", title: "Loading data", section: "Data" },
  { slug: "server-functions", title: "Server functions", section: "Data" },
  { slug: "forms", title: "Forms and validation", section: "Data" },
  { slug: "uploads", title: "File uploads", section: "Data" },
  { slug: "server", title: "Server rendering", section: "Server" },
  { slug: "middleware", title: "Middleware", section: "Server" },
  { slug: "sessions", title: "Sessions", section: "Server" },
  { slug: "api-routes", title: "API routes", section: "Server" },
  { slug: "websockets", title: "WebSockets", section: "Server" },
  { slug: "environment", title: "Environment variables", section: "Server" },
  { slug: "i18n", title: "Internationalization", section: "App-wide" },
  { slug: "router", title: "Router", section: "Without routes/" },
  { slug: "own-server", title: "Your own server", section: "Without routes/" },
  { slug: "cli", title: "CLI", section: "Tools" },
  { slug: "hot-components", title: "Hot components", section: "Tools" },
  { slug: "ai", title: "Overview", section: "AI", head: "fk with AI assistants" },
  { slug: "ai/project", title: "Set up a project", section: "AI", head: "Set up an fk project for an AI assistant" },
  { slug: "ai/docs", title: "Docs for assistants", section: "AI", head: "fk's docs for AI assistants" },
  { slug: "ai/debugging", title: "Debugging", section: "AI", head: "Debug an fk app with an AI assistant" },
  { slug: "ai/mistakes", title: "Common mistakes", section: "AI", head: "What AI assistants get wrong in fk" },
  { slug: "deploy", title: "Overview", section: "Deploy", head: "Deploy" },
  { slug: "deploy/docker", title: "Docker", section: "Deploy", head: "Deploy with Docker" },
  { slug: "deploy/fly", title: "Fly.io", section: "Deploy", head: "Deploy to Fly.io" },
  { slug: "deploy/railway", title: "Railway", section: "Deploy", head: "Deploy to Railway" },
  { slug: "deploy/render", title: "Render", section: "Deploy", head: "Deploy to Render" },
  { slug: "deploy/cloudflare", title: "Cloudflare", section: "Deploy", head: "Deploy to Cloudflare Workers" },
  { slug: "deploy/static", title: "Static sites", section: "Deploy", head: "Deploy a static site" },
  { slug: "deploy/github-pages", title: "GitHub Pages", section: "Deploy", head: "Deploy to GitHub Pages" },
  { slug: "deploy/gitlab-pages", title: "GitLab Pages", section: "Deploy", head: "Deploy to GitLab Pages" },
  { slug: "deploy/codeberg-pages", title: "Codeberg Pages", section: "Deploy", head: "Deploy to Codeberg Pages" },
  { slug: "deploy/vercel", title: "Vercel", section: "Deploy", head: "Deploy to Vercel" },
  { slug: "compiler", title: "Compiler", section: "Going further" },
  { slug: "security", title: "Security", section: "Going further" },
];
