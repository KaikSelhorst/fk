// The Lab's study of "work after the response": /lab/after-response (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "after-response",
  title: "Work after the response",
  question:
    "How does a load, an endpoint or a server function run something after its response (a log, an e-mail, an analytics call) without the platform cutting it off?",
  status: "decided",
  chosen: "after-fn",
  criteria: [
    { key: "same", label: "Same everywhere", hint: "the code runs to its end on Bun, Vercel and Workers alike" },
  ],
  notes: [
    "Bun (and a container): the process lives on, so a promise not awaited runs to its end. On Vercel and Workers, once the " +
      "response is sent the instance may be frozen or stopped: a promise still running is cut, without an error.",
    "Workers: `ctx.waitUntil(promise)`, `ctx` the third argument of `fetch`, or `waitUntil` imported from " +
      "\"cloudflare:workers\" anywhere in a request. Vercel: `waitUntil` from the @vercel/functions package; Next reaches it " +
      "through a request context object Vercel puts on a global symbol (to verify for the Bun runtime, and whether fk can read " +
      "it with no package).",
    "Today fk has nothing for it: an app on Bun writes `void sendMail()`, which works there and fails silently elsewhere.",
    "In fk dev and in tests, the work after a response runs too, and its error is shown (the overlay, a test's failure), not " +
      "lost.",
    "Chosen by the user, 2026-12-03, with these refinements:",
    "After means after the whole response: a page streamed with Suspense runs `fn` once its last part is sent, not when its " +
      "headers go.",
    "A container is part of \"the same everywhere\": on SIGTERM the Bun server stops taking requests and waits for the " +
      "pending after() work (with a deadline) before it exits. Without it a deploy on Fly or Railway cuts the e-mail as Vercel would.",
    "Inside `fn`: the request's locals, cookies() to read and the request itself; setting a cookie is an error that says " +
      "the response is gone.",
    "Several after() in one request start in the order they were called and run together; the request is kept alive until " +
      "all have settled. An error is logged (the overlay in fk dev), never thrown at the reader.",
    "Vercel: if fk cannot reach Vercel's waitUntil without a package, the build (or the first call) says so: never a cut " +
      "without a word.",
    "Limits stated in the docs (Workers: about 30 s after the response; Vercel: the function's maxDuration), with a warning " +
      "in development when a task takes longer.",
  ],
  frameworks: [
    {
      name: "Next.js",
      code: `import { after } from "next/server";
export async function POST(request: Request) {
  after(() => log(request)); // after the response is sent
  return Response.json({ ok: true });
}`,
      complaints: [
        "after() callbacks not run consistently on Cloudflare through OpenNext (issue 912)",
        "Rules about what after() may read (cookies, headers) per place it is called",
      ],
    },
    {
      name: "SvelteKit",
      code: `export async function POST({ platform }) {
  platform?.context.waitUntil(log()); // Cloudflare's adapter only
  return json({ ok: true });
}`,
      complaints: ["`platform` is the adapter's: undefined on Node, so the app checks for it", "Different code per adapter"],
    },
    {
      name: "Nitro / Nuxt",
      code: `export default defineEventHandler((event) => {
  event.waitUntil(log());
  return { ok: true };
});`,
      complaints: ["Only where an event is at hand: a helper deep in the code needs it passed down"],
    },
    {
      name: "Hono",
      code: `app.post("/", (c) => {
  c.executionCtx.waitUntil(log()); // throws outside Workers
  return c.json({ ok: true });
});`,
      complaints: ["executionCtx throws on Bun and Node: the code is Workers'"],
    },
  ],
  options: [
    {
      id: "after-fn",
      name: "after(fn) from fk/routes",
      summary:
        "One function, callable anywhere during a request (a load, an endpoint, a server function, a middleware): `fn` runs " +
        "after the response is sent. Bun: runs it, its error logged. Workers: `ctx.waitUntil`. Vercel: its waitUntil. Outside " +
        "a request, an error that says so.",
      code: `import { after, server } from "fk/routes";
export const subscribe = server(async (email: string) => {
  await db.add(email);
  after(() => sendWelcome(email)); // the reader does not wait for the e-mail
  return { ok: true };
});`,
      pros: [
        "The same line on every platform",
        "Found by its name (Next's, which many know)",
        "Errors after the response are reported, not lost",
      ],
      cons: ["One more export in fk/routes", "Vercel's waitUntil without @vercel/functions: through its global context (to verify)"],
      cost: "a small function per platform; 0 B in apps that do not import it",
      scores: { dx: 5, performance: 5, size: 5, effort: 4, familiar: 5, same: 5 },
      recommended: true,
    },
    {
      id: "platform-own",
      name: "The platform's own (no fk API)",
      summary: "fk adds nothing: on Workers `import { waitUntil } from \"cloudflare:workers\"`, on Vercel @vercel/functions, on Bun nothing.",
      code: `import { waitUntil } from "cloudflare:workers"; // Workers only
waitUntil(sendWelcome(email));`,
      pros: ["The platform's API (GUIDELINES rule 2)", "Nothing to build"],
      cons: ["The import changes with the platform: the app is not the same code on each", "On Bun, nothing to import: `void` that fails elsewhere"],
      cost: "docs only",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, same: 1 },
    },
    {
      id: "wait-until",
      name: "waitUntil(promise) from fk/routes",
      summary: "The platforms' name and shape, a promise instead of a function: `waitUntil(sendWelcome(email))`.",
      code: `import { waitUntil } from "fk/routes";
waitUntil(sendWelcome(email)); // started now, kept alive after the response`,
      pros: ["The name Workers and Vercel use", "Same everywhere"],
      cons: [
        "The work starts before the response is sent (it competes with rendering), where after() starts it once the reader has the page",
        "A name that says what the platform does, not what the app wants",
      ],
      cost: "as after(fn)",
      scores: { dx: 4, performance: 4, size: 5, effort: 4, familiar: 4, same: 5 },
    },
  ],
};
