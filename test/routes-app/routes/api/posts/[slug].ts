// An endpoint: GET and POST, with the page's data source. Never in the browser's bundle.
import type { HandlerArgs } from "fk/routes";
import { db } from "../../../lib/db";

export const GET = async ({ params }: HandlerArgs) => (await db.post(params.slug!)) ?? new Response("no such post", { status: 404 });

export const POST = async ({ params, request }: HandlerArgs) => Response.json({ liked: params.slug, by: await request.text() }, { status: 201 });
