import { app } from "../../api/hono";

export { websocket } from "hono/bun";
export const fetch = app.fetch;
