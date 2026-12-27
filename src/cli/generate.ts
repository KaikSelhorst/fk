// The server and the client fk writes from routes/ (.fk/), and its types.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { appFile, guarded, manifest, routeTypes, scanRoutes, sessionFile } from "../build/routes-scan";
import { deployBase, staticBuild } from "./args";
import { readLocales, routeMessages } from "./messages";
import { cssFiles } from "./plugins";
import { stop } from "./report";

/** The platform's rule for a page load's view transitions, which the router's navigations follow too (see viewTransitions). */
const VIEW_TRANSITION = /@view-transition\s*\{[^}]*\bnavigation\s*:\s*auto\b/;

/** CSS that reads the router's transition type `layout` (see layoutTypes). */
const LAYOUT_TYPE = /:active-view-transition-type\([^)]*\blayout\b/;

/** Whether a page of the app is one a navigation asks the server for though it has no load (see guarded): the client's code for them only then. */
export let guards = false;

/**
 * File-based routing: the server and the client of `routes/`, written into
 * `.fk/` (the routes scanned now: a dev restart picks up new files).
 */
export function generate(root: string, strict = false): { server: string; client: string } {
  const routes = scanRoutes(join(root, "routes"), (m) => console.warn(`\x1b[33mfk\x1b[0m routes/${m}`));
  guards = !staticBuild && routes.some((r) => guarded(routes, r));
  const dir = join(root, ".fk");
  mkdirSync(dir, { recursive: true });
  // the routes' types, and the file that brings them into the app's TypeScript
  // (.fk/ is out of tsconfig's default include, as a hidden folder)
  const types = join(dir, "routes.d.ts");
  // routes/session.ts: how its sessions work, and their data's type
  const sessionConfig = sessionFile(join(root, "routes"));
  // routes/i18n.ts: the app's languages, their messages checked
  const i18nConfig = appFile(join(root, "routes"), "i18n");
  const locales = i18nConfig === null ? null : readLocales(root, i18nConfig, strict);
  const msgs = locales === null ? [] : Object.entries(locales.files);
  // each route's messages, per locale: .fk/messages/<locale>/<route id>.ts re-exporting the ones it reads
  const routeMsgs = new Map<string, Record<string, string>>();
  if (locales !== null)
    for (const r of routes) {
      if (r.kind !== "page" && r.kind !== "layout" && r.kind !== "error") continue;
      const used = routeMessages(r.file, locales.names, root, join(root, "messages") + sep);
      const each: Record<string, string> = {};
      for (const [l] of msgs) {
        const out = join(dir, "messages", l, r.id + ".ts");
        mkdirSync(dirname(out), { recursive: true });
        // each from its file: a variant's own, the rest from its fallback's
        const by = new Map<string, string[]>();
        for (const n of used) {
          const src = locales.source(l, n);
          by.set(src, [...(by.get(src) ?? []), n]);
        }
        writeIfChanged(out, by.size === 0 ? "export {};\n" : [...by].map(([src, ns]) => `export { ${ns.join(", ")} } from ${JSON.stringify(src)};\n`).join(""));
        each[l] = out;
      }
      routeMsgs.set(r.id, each);
    }
  writeIfChanged(types, routeTypes(join(root, "routes"), routes, types, sessionConfig, locales?.files[locales.def] ?? null, locales === null ? null : i18nConfig));
  writeIfChanged(join(root, "fk-env.d.ts"), FK_ENV);
  const server = join(dir, "server.ts");
  const client = join(dir, "client.ts");
  const errors = routes.some((r) => r.kind === "error");
  // the routes' CSS files only for an app that has CSS (see routeStyles); view
  // transitions only for one whose CSS asks for them, their type `layout` for one whose CSS reads it
  const sheets = cssFiles(root);
  const css = sheets.length > 0;
  // (public/'s too: a stylesheet linked by hand is the app's CSS as much)
  const pub = join(root, "public");
  const styles = [...sheets, ...(existsSync(pub) ? cssFiles(pub, [], false) : [])].map((f) => readFileSync(f, "utf8"));
  const transitions = styles.some((c) => VIEW_TRANSITION.test(c));
  const layoutType = transitions && styles.some((c) => LAYOUT_TYPE.test(c));
  // WebSockets: an app with a socket (the handshakes' code only then)
  const sockets = routes.some((r) => r.socket);
  writeIfChanged(
    server,
    `// written by fk from routes/ (do not edit)\nimport { renderToResponse } from "fk/server";\nimport { ${sessionConfig === null ? "" : "configureSessions, openSession, "}${sockets ? "handshakes, " : ""}${deployBase === "" ? "" : "baseRequest, "}dataRequest, dataResponse, endpointResponse, errorPages, FileRouter, fnResponse, formFlash, pageResponse, respond, routeHead, serverLoad${locales === null ? "" : ", configureLocales, localize, localeBase, localeHead, requestLocale"} } from "fk/internal/routes";\n${sessionConfig === null ? "" : `import sessions from ${JSON.stringify(sessionConfig)};\n`}${manifest(routes, "server")}\n` +
      // the app's languages: every locale's messages on the server
      (locales === null ? "" : `import i18n from ${JSON.stringify(i18nConfig)};\n${msgs.map(([, f], i) => `import * as msg${i} from ${JSON.stringify(f)};\n`).join("")}configureLocales(i18n, { ${msgs.map(([l], i) => `${JSON.stringify(l)}: msg${i}`).join(", ")} });\n`) +
      // sessions read before the request's code runs: with routes/session.ts (its store's are async); without, session() opens its cookie
      (sessionConfig === null ? "" : `configureSessions(sessions);\n`) +
      `// what renders (the loads run with the whole manifest: their middleware)\nconst pages = routes.filter((r) => r.kind === "page" || r.kind === "layout" || r.kind === "error");\nconst load: typeof serverLoad = (_, ...args) => serverLoad(routes, ...args);\n` +
      // the request's session opened first: its middleware, loads and handlers read it at once
      `export const answer = async (request: Request, server?: Parameters<typeof endpointResponse>[2]) => {\n${sessionConfig === null ? "" : "  // (no session cookie: nothing to wait for)\n  const opening = openSession(request);\n  if (opening !== undefined) await opening;\n"}  return (request.headers.has("x-fk-data") ? await dataResponse(routes, request) : null) ??\n  (request.method === "POST" ? await fnResponse(routes, request) : null) ??\n  (await endpointResponse(routes, request, server${sockets ? ", handshakes" : ""})) ??\n  pageResponse(routes, request, (failure) => renderToResponse(() => FileRouter({ routes: pages, request, load, form: formFlash, failure, errors: errorPages${locales === null ? (deployBase === "" ? "" : `, base: ${JSON.stringify(deployBase)}`) : ", base: localeBase(request)"} }), { request, head: routeHead(routes, request, failure)${locales === null ? "" : " + localeHead(request), lang: requestLocale(request)"} }));\n};\n` +
      // with locales, the request as the routes see it (its locale's prefix read and taken off), or the redirect to send
      // the request as the routes see it: without the deploy base (fk build --base), a navigation's data
      // request (by path: see dataPath) as its page's, its locale's prefix read and taken off; or the answer to send
      `export default (request: Request, server?: Parameters<typeof endpointResponse>[2]) => {\n` +
      (deployBase === "" ? "" : `  const based = baseRequest(request);\n  if (based instanceof Response) return based;\n`) +
      `  const ${locales === null ? "r" : "d"} = dataRequest(${deployBase === "" ? "request" : "based"});\n` +
      (locales === null ? "  return respond(r, answer(r, server));\n" : "  const r = localize(d);\n  return r instanceof Response ? r : respond(r, answer(r, server));\n") +
      `};\n` +
      // the platform (a disk for uploads; publish() goes through it in an app with a socket), given by the server once it serves
      `export { serving } from "fk/internal/routes";\n` +
      // routes/session.ts: the built server checks its secret as it starts
      (sessionConfig === null ? "" : `export { checkSessions } from "fk/internal/routes";\n`),
  );
  writeIfChanged(
    client,
    // the error pages' code only for an app that has some, the CSS files' for one with CSS
    `// written by fk from routes/ (do not edit)\nimport { hydrate } from "fk";\nimport { FileRouter, preloadRoutes${errors ? ", errorPages, sentFailure" : ""}${css ? ", routeStyles" : ""}${transitions ? ", viewTransitions" : ""}${layoutType ? ", layoutTypes" : ""}${locales === null ? "" : ", configureLocales, localBase, localPath, withMessages"} } from "fk/internal/routes";\n` +
      // with locales, each route's module and its messages, in the page's locale, together
      (locales === null ? "" : `import i18n from ${JSON.stringify(i18nConfig)};\nconfigureLocales(i18n);\n`) +
      `${manifest(routes, "client", locales === null ? undefined : (r, load) => `withMessages(${load}, { ${Object.entries(routeMsgs.get(r.id)!).map(([l, f]) => `${JSON.stringify(l)}: () => import(${JSON.stringify(f)})`).join(", ")} })`, guards)}\n` +

      `${transitions ? `viewTransitions(${layoutType ? "true, layoutTypes" : ""});\n` : ""}await preloadRoutes(routes${errors ? ", sentFailure()" : locales !== null ? ", undefined" : ""}${locales === null ? "" : ", localPath()"});\nhydrate(() => FileRouter({ routes${errors ? ", errors: errorPages" : ""}${css ? ", styles: routeStyles" : ""}${locales === null ? (deployBase === "" ? "" : `, base: ${JSON.stringify(deployBase)}`) : ", base: localBase()"} }));\n`,
  );
  return { server, client };
}

/** fk-env.d.ts, in the app's folder: brings the routes' types in (commit it; fk dev and fk build write what it points to). */
const FK_ENV = `// written by fk: the routes' types, which fk dev and fk build write into .fk/ (commit this file)
/// <reference path="./.fk/routes.d.ts" />

// CSS imported from code: a CSS module's classes, by their names in the file
// (each the name it has on the page, unique to the file), and global CSS
declare module "*.module.css" {
  const classes: { readonly [name: string]: string };
  export default classes;
}
declare module "*.css" {}
`;

/** Writes `content` unless the file has it already (its watchers left alone). */
export function writeIfChanged(path: string, content: string) {
  if (existsSync(path) && readFileSync(path, "utf8") === content) return;
  writeFileSync(path, content);
}

/** What reads routes/, or fk stopped with its message when a route's name is one it cannot read (see scanRoutes). */
export function routesOrStop<T>(read: () => T): T {
  try {
    return read();
  } catch (e) {
    if (e instanceof Error && e.message.startsWith("routes/")) stop(e.message);
    throw e;
  }
}
