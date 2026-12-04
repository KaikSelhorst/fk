// /search.json: the docs' search index, every guide's sections with their text, written once by the
// build (prerender()). The search box (pages/search.tsx) fetches it when it first opens.
import type { Component } from "fk";
import { prerender } from "fk/routes";
import { renderToString } from "fk/server";
import { GUIDES } from "../guides";
import { slug } from "../slug";
import g0 from "./docs/introduction.tsx";
import g1 from "./docs/installation.tsx";
import g2 from "./docs/quick-start.tsx";
import g3 from "./docs/reactivity.tsx";
import g4 from "./docs/stores.tsx";
import g5 from "./docs/components.tsx";
import g6 from "./docs/control-flow.tsx";
import g7 from "./docs/lists.tsx";
import g8 from "./docs/head.tsx";
import g9 from "./docs/styles.tsx";
import g10 from "./docs/fonts.tsx";
import g11 from "./docs/animations.tsx";
import g12 from "./docs/sound.tsx";
import g13 from "./docs/file-routing.tsx";
import g14 from "./docs/navigation.tsx";
import g15 from "./docs/typed-routes.tsx";
import g16 from "./docs/error-pages.tsx";
import g17 from "./docs/static-pages.tsx";
import g18 from "./docs/async.tsx";
import g19 from "./docs/data.tsx";
import g20 from "./docs/server-functions.tsx";
import g21 from "./docs/forms.tsx";
import g22 from "./docs/uploads.tsx";
import g23 from "./docs/server.tsx";
import g24 from "./docs/middleware/index.tsx";
import g25 from "./docs/sessions.tsx";
import g26 from "./docs/api-routes.tsx";
import g27 from "./docs/websockets.tsx";
import g28 from "./docs/environment.tsx";
import g29 from "./docs/i18n.tsx";
import g30 from "./docs/router.tsx";
import g31 from "./docs/own-server.tsx";
import g32 from "./docs/cli.tsx";
import g33 from "./docs/hot-components.tsx";
import g34 from "./docs/deploy/index.tsx";
import g35 from "./docs/deploy/docker.tsx";
import g36 from "./docs/deploy/fly.tsx";
import g37 from "./docs/deploy/railway.tsx";
import g38 from "./docs/deploy/render.tsx";
import g39 from "./docs/deploy/cloudflare.tsx";
import g40 from "./docs/deploy/static.tsx";
import g41 from "./docs/deploy/github-pages.tsx";
import g42 from "./docs/deploy/gitlab-pages.tsx";
import g43 from "./docs/deploy/codeberg-pages.tsx";
import g44 from "./docs/deploy/vercel.tsx";
import g45 from "./docs/compiler.tsx";
import g46 from "./docs/security.tsx";

/** Each guide's page, by its slug (a guide missing here stops the build). */
const PAGES: Record<string, Component> = {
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
};

/** A section of a guide: its heading (none for the text before the first), its id, its text. */
export type Entry = [guide: number, heading: string, id: string, text: string];

export interface SearchIndex {
  guides: { slug: string; title: string; section: string }[];
  entries: Entry[];
}

export const paths = prerender();

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const text = (html: string) =>
  html
    // a block's tag a space between words, an inline one (a code token's span) nothing
    .replace(/<\/?(?:p|li|ul|ol|td|th|tr|table|div|pre|br|h\d|section|article|aside|dd|dt|figure)\b[^>]*>/g, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? (e[0] === "#" ? String.fromCodePoint(Number(e.slice(1))) : m))
    .replace(/\s+/g, " ")
    .trim();

export const GET = async () => {
  const entries: Entry[] = [];
  for (const [i, g] of GUIDES.entries()) {
    const Page = PAGES[g.slug];
    if (Page === undefined) throw new Error(`routes/search.json.ts: the guide "${g.slug}" (docs/guides.ts) has no page in PAGES: import its route file there`);
    let html = await renderToString(() => <Page />);
    // the guide only: no head tags, scripts, diagrams' drawings, the links to the guides before and after
    html = html
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<(script|style|svg|title|nav|button)\b[\s\S]*?<\/\1>/g, " ")
      .replace(/<(meta|link)\b[^>]*>/g, "");
    // the ids the layout gives the headings (pages/docs/layout.tsx): one written in the page, else from the text
    const taken = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]!));
    const parts = html.split(/<h[23]\b([^>]*)>([\s\S]*?)<\/h[23]>/);
    entries.push([i, "", "", text(parts[0]!.replace(/<h1\b[\s\S]*?<\/h1>/, ""))]);
    for (let k = 1; k < parts.length; k += 3) {
      const heading = text(parts[k + 1]!);
      let id = /\sid="([^"]+)"/.exec(parts[k]!)?.[1];
      if (id === undefined) {
        id = slug(heading) || "section";
        for (let n = 2; taken.has(id); n++) id = `${slug(heading)}-${n}`;
        taken.add(id);
      }
      entries.push([i, heading, id, text(parts[k + 2]!)]);
    }
  }
  const index: SearchIndex = { guides: GUIDES.map(({ slug, title, section }) => ({ slug, title, section })), entries };
  return Response.json(index);
};
