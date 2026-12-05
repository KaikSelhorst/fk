// Each guide's page component, by its slug: what the search's index, the guides' Markdown
// (/docs/<guide>.md) and /llms-full.txt render. A guide missing here stops the build.
import type { Component } from "fk";
import { renderToString } from "fk/server";
import type { Guide } from "./guides";
import { content, markdown } from "./markdown";
import { SITE } from "./pages/seo";
import g0 from "./routes/docs/introduction.tsx";
import g1 from "./routes/docs/installation.tsx";
import g2 from "./routes/docs/quick-start.tsx";
import g3 from "./routes/docs/reactivity.tsx";
import g4 from "./routes/docs/stores.tsx";
import g5 from "./routes/docs/components.tsx";
import g6 from "./routes/docs/control-flow.tsx";
import g7 from "./routes/docs/lists.tsx";
import g8 from "./routes/docs/head.tsx";
import g9 from "./routes/docs/styles.tsx";
import g10 from "./routes/docs/fonts.tsx";
import g11 from "./routes/docs/animations.tsx";
import g12 from "./routes/docs/sound.tsx";
import g13 from "./routes/docs/file-routing.tsx";
import g14 from "./routes/docs/navigation.tsx";
import g15 from "./routes/docs/typed-routes.tsx";
import g16 from "./routes/docs/error-pages.tsx";
import g17 from "./routes/docs/static-pages.tsx";
import g18 from "./routes/docs/async.tsx";
import g19 from "./routes/docs/data.tsx";
import g20 from "./routes/docs/server-functions.tsx";
import g21 from "./routes/docs/forms.tsx";
import g22 from "./routes/docs/uploads.tsx";
import g23 from "./routes/docs/server.tsx";
import g24 from "./routes/docs/middleware/index.tsx";
import g25 from "./routes/docs/sessions.tsx";
import g26 from "./routes/docs/api-routes.tsx";
import g27 from "./routes/docs/websockets.tsx";
import g28 from "./routes/docs/environment.tsx";
import g29 from "./routes/docs/i18n.tsx";
import g30 from "./routes/docs/router.tsx";
import g31 from "./routes/docs/own-server.tsx";
import g32 from "./routes/docs/cli.tsx";
import g33 from "./routes/docs/hot-components.tsx";
import g34 from "./routes/docs/deploy/index.tsx";
import g35 from "./routes/docs/deploy/docker.tsx";
import g36 from "./routes/docs/deploy/fly.tsx";
import g37 from "./routes/docs/deploy/railway.tsx";
import g38 from "./routes/docs/deploy/render.tsx";
import g39 from "./routes/docs/deploy/cloudflare.tsx";
import g40 from "./routes/docs/deploy/static.tsx";
import g41 from "./routes/docs/deploy/github-pages.tsx";
import g42 from "./routes/docs/deploy/gitlab-pages.tsx";
import g43 from "./routes/docs/deploy/codeberg-pages.tsx";
import g44 from "./routes/docs/deploy/vercel.tsx";
import g45 from "./routes/docs/compiler.tsx";
import g46 from "./routes/docs/security.tsx";
import g47 from "./routes/docs/ai.tsx";

/** Each guide's page, by its slug (a guide missing here stops the build). */
export const PAGES: Record<string, Component> = {
  "introduction": g0,
  "installation": g1,
  "quick-start": g2,
  "reactivity": g3,
  "stores": g4,
  "components": g5,
  "control-flow": g6,
  "lists": g7,
  "head": g8,
  "styles": g9,
  "fonts": g10,
  "animations": g11,
  "sound": g12,
  "file-routing": g13,
  "navigation": g14,
  "typed-routes": g15,
  "error-pages": g16,
  "static-pages": g17,
  "async": g18,
  "data": g19,
  "server-functions": g20,
  "forms": g21,
  "uploads": g22,
  "server": g23,
  "middleware": g24,
  "sessions": g25,
  "api-routes": g26,
  "websockets": g27,
  "environment": g28,
  "i18n": g29,
  "router": g30,
  "own-server": g31,
  "cli": g32,
  "hot-components": g33,
  "deploy": g34,
  "deploy/docker": g35,
  "deploy/fly": g36,
  "deploy/railway": g37,
  "deploy/render": g38,
  "deploy/cloudflare": g39,
  "deploy/static": g40,
  "deploy/github-pages": g41,
  "deploy/gitlab-pages": g42,
  "deploy/codeberg-pages": g43,
  "deploy/vercel": g44,
  "compiler": g45,
  "security": g46,
  "ai": g47,
};

/** A guide's own HTML: its page rendered alone (no layout), without what is not its text (see content). */
export async function guideHtml(g: Guide): Promise<string> {
  const Page = PAGES[g.slug];
  if (Page === undefined) throw new Error(`docs/guide-pages.tsx: the guide "${g.slug}" (docs/guides.ts) has no page in PAGES: import its route file there`);
  return content(await renderToString(() => <Page />));
}

/** A guide as Markdown: its title, where it is, its description, then its text. */
export const guideMarkdown = async (g: Guide) =>
  `<!-- ${SITE}/docs/${g.slug}: ${g.description} -->\n\n` + markdown(await guideHtml(g), SITE);
