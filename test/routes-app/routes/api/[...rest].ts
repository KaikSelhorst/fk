// A router mounted under /api (any fetch handler: Hono's app.fetch, or this).
export const fetch = (request: Request) => Response.json({ router: `${request.method} ${new URL(request.url).pathname}` });
