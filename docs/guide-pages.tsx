// Each guide's page component, by its slug: what the search's index, the guides' Markdown
// (/docs/<guide>.md) and /llms-full.txt render. A guide missing here stops the build.
import type { Component } from "fk";
import { renderToString } from "fk/server";
import type { Guide } from "./guides";
import { content, markdown } from "./markdown";
import { SITE } from "./pages/seo";
import * as g0 from "./routes/docs/introduction.tsx";
import * as g1 from "./routes/docs/installation.tsx";
import * as g2 from "./routes/docs/quick-start.tsx";
import * as g3 from "./routes/docs/reactivity.tsx";
import * as g4 from "./routes/docs/stores.tsx";
import * as g5 from "./routes/docs/components.tsx";
import * as g6 from "./routes/docs/control-flow.tsx";
import * as g7 from "./routes/docs/lists.tsx";
import * as g8 from "./routes/docs/head.tsx";
import * as g9 from "./routes/docs/styles.tsx";
import * as g10 from "./routes/docs/fonts.tsx";
import * as g11 from "./routes/docs/animations.tsx";
import * as g12 from "./routes/docs/sound.tsx";
import * as g13 from "./routes/docs/file-routing.tsx";
import * as g14 from "./routes/docs/navigation.tsx";
import * as g15 from "./routes/docs/typed-routes.tsx";
import * as g16 from "./routes/docs/error-pages.tsx";
import * as g17 from "./routes/docs/static-pages.tsx";
import * as g18 from "./routes/docs/async.tsx";
import * as g19 from "./routes/docs/data.tsx";
import * as g20 from "./routes/docs/server-functions.tsx";
import * as g21 from "./routes/docs/forms.tsx";
import * as g22 from "./routes/docs/uploads.tsx";
import * as g23 from "./routes/docs/server.tsx";
import * as g24 from "./routes/docs/middleware/index.tsx";
import * as g25 from "./routes/docs/sessions.tsx";
import * as g26 from "./routes/docs/api-routes.tsx";
import * as g27 from "./routes/docs/websockets.tsx";
import * as g28 from "./routes/docs/environment.tsx";
import * as g29 from "./routes/docs/i18n.tsx";
import * as g30 from "./routes/docs/router.tsx";
import * as g31 from "./routes/docs/own-server.tsx";
import * as g32 from "./routes/docs/cli.tsx";
import * as g33 from "./routes/docs/hot-components.tsx";
import * as g34 from "./routes/docs/deploy/index.tsx";
import * as g35 from "./routes/docs/deploy/docker.tsx";
import * as g36 from "./routes/docs/deploy/fly.tsx";
import * as g37 from "./routes/docs/deploy/railway.tsx";
import * as g38 from "./routes/docs/deploy/render.tsx";
import * as g39 from "./routes/docs/deploy/cloudflare.tsx";
import * as g40 from "./routes/docs/deploy/static.tsx";
import * as g41 from "./routes/docs/deploy/github-pages.tsx";
import * as g42 from "./routes/docs/deploy/gitlab-pages.tsx";
import * as g43 from "./routes/docs/deploy/codeberg-pages.tsx";
import * as g44 from "./routes/docs/deploy/vercel.tsx";
import * as g45 from "./routes/docs/compiler.tsx";
import * as g46 from "./routes/docs/security.tsx";
import * as g47 from "./routes/docs/ai/index.tsx";
import * as g48 from "./routes/docs/ai/project.tsx";
import * as g49 from "./routes/docs/ai/docs.tsx";
import * as g50 from "./routes/docs/ai/debugging.tsx";
import * as g51 from "./routes/docs/ai/mistakes.tsx";

/** Each guide's module (its page, its description), by its slug (a guide missing here stops the build). */
export const PAGES: Record<string, { default: Component; description: string }> = {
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
  "ai/project": g48,
  "ai/docs": g49,
  "ai/debugging": g50,
  "ai/mistakes": g51,
};

/** A guide's own HTML: its page rendered alone (no layout), without what is not its text (see content). */
export async function guideHtml(g: Guide): Promise<string> {
  const Page = PAGES[g.slug]?.default;
  if (Page === undefined) throw new Error(`docs/guide-pages.tsx: the guide "${g.slug}" (docs/guides.ts) has no page in PAGES: import its route file there`);
  return content(await renderToString(() => <Page />));
}

/** A guide's description, from its own file (what its <meta name="description"> says). */
export const descriptionOf = (g: Guide): string => PAGES[g.slug]!.description;

/** A guide as Markdown: where it is and its description, then its text. */
export const guideMarkdown = async (g: Guide) =>
  `<!-- ${SITE}/docs/${g.slug}: ${descriptionOf(g)} -->\n\n` + markdown(await guideHtml(g), SITE);
