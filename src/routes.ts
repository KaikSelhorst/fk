// fk/routes: file-based routing. The fk CLI scans `routes/` (see
// src/build/routes-scan.ts) and builds a server and a client from it; this is what
// they run.
//
//   routes/layout.tsx        a layout (reserved name): wraps its folder's pages
//   routes/index.tsx         /
//   routes/posts/[slug].tsx  /posts/:slug
//   routes/[...rest].tsx     anything else
//   routes/api/likes.ts      an endpoint: exports GET, POST… (no component)
//   routes/api/[...rest].ts  exports fetch: a router (Hono…) gets every request under /api
//   routes/chat/socket.ts    exports socket: a WebSocket's events, after the folder's middleware (the path is the room)
//   routes/admin/middleware.ts  runs first for every request under /admin (pages, their data, endpoints)
//   routes/error.tsx         what shows when a route below fails (a load's error(), an unknown path)
//
// A page or a layout may export `load`, which runs on the server only (the
// browser's build drops it, and what only it imports): its result is the
// component's `data`. On the server the page waits for its data and sends
// it with the page (a resource: hydration does not load it again); in the
// browser, a navigation fetches the next route's data and code, and keeps
// the page it leaves until both are there.
//
// The code is in src/routes/, a file per subject; this one lists what the
// rest of fk, the server and the code fk writes import of it.
export { server } from "./fn";
export { cookies, forFile, nonce, nonceOf, serving, type CookieOptions, type Cookies } from "./routes/request";
export {
  checkSessions,
  configureSessions,
  d1Store,
  kvStore,
  objectStore,
  openSession,
  session,
  sessions,
  sqliteStore,
  type Session,
  type SessionData,
  type Sessions,
  type SessionsConfig,
  type SessionStore,
} from "./routes/sessions";
export { href, layoutTypes, viewTransitions, type ParamsOf, type RouteKey } from "./router";
export {
  type DataOf,
  type ErrorProps,
  type FolderKey,
  type FolderLocals,
  type Handler,
  type HandlerArgs,
  type LoadArgs,
  type Locals,
  type LocalsOf,
  type MiddlewareArgs,
  type OnResponse,
  type PageProps,
  type Platform,
  type RouteEntry,
  type RouteFailure,
  type RouteModule,
  type Socket,
  type SocketData,
  type SocketMessage,
  type SocketPeer,
  type SocketSend,
  type TypedResponse,
} from "./routes/types";
export { errorPages, FileRouter, layoutData, preloadRoutes, routeStyles, sentFailure } from "./routes/browser";
export { after, error, lateAnswer, locals, logError, middlewareResponse, redirect, respond } from "./routes/answers";
export { dataResponse, pageResponse, routeHead, routeTail, serverLoad, statusLine } from "./routes/pages";
export { baseRequest, chainOf, dataPath, dataRequest, findPage, pathKey } from "./routes/paths";
export { handshakes, publish, socketOf, type SocketKey } from "./routes/sockets";
export { endpointResponse } from "./routes/endpoints";
export {
  fnResponse,
  formFlash,
  formResult,
  pending,
  progress,
  type CallResult,
  type Failure,
  type FormResult,
  type Invalid,
  type Progress,
  type SchemaFailure,
  type SchemaInput,
  type SchemaOutput,
  type ServerFn,
  type StandardSchema,
  type Untyped,
  type Wire,
} from "./routes/functions";
export {
  alternate,
  configureLocales,
  format,
  localBase,
  locale,
  localeBase,
  localeHead,
  locales,
  localize,
  localPath,
  messages,
  plural,
  requestLocale,
  withMessages,
  type Locale,
  type Locales,
  type LocalesConfig,
  type Messages,
} from "./routes/locales";
export { pathsOf, prerender, staticResponse, type Prerender } from "./routes/static";
export { prerenderEndpoints, prerenderPages } from "./routes/prerender";
export { pages, sitemap, type SitemapEntry, type SitemapPath } from "./routes/sitemap";
