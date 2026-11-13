import { json } from "@sveltejs/kit";
import { getPost } from "../../../../lib/data";

export const GET = async ({ params }) => json(await getPost(params.slug));

export const POST = async ({ params, request }) => json({ liked: params.slug, by: (await request.json()).by });
