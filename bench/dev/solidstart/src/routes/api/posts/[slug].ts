import type { APIEvent } from "@solidjs/start/server";
import { getPost } from "../../../data";

export async function GET({ params }: APIEvent) {
  return Response.json(await getPost(params.slug!));
}

export async function POST({ params, request }: APIEvent) {
  const { by } = (await request.json()) as { by: string };
  return Response.json({ liked: params.slug, by });
}
