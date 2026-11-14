import type { HandlerArgs } from "fk/routes";
import { db } from "../../../lib/db";

export const GET = ({ params }: HandlerArgs<"/api/posts/[slug]">) => db.post(params.slug);
export const POST = ({ params }: HandlerArgs<"/api/posts/[slug]">) => db.like(params.slug);
