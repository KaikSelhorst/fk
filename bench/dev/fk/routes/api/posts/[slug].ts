// The API route of bench/meta/api.ts: a post as JSON, and a write that reads a JSON body.
import type { HandlerArgs } from "fk/routes";
import { getPost } from "../../../data";

export const GET = ({ params }: HandlerArgs) => getPost(params.slug!);

export const POST = async ({ params, request }: HandlerArgs) => ({ liked: params.slug, by: ((await request.json()) as { by: string }).by });
