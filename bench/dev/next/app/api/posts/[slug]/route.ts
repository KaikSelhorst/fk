import { getPost } from "../../../../data";

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  return Response.json(await getPost((await params).slug));
}

export async function POST(request: Request, { params }: Ctx) {
  const { by } = (await request.json()) as { by: string };
  return Response.json({ liked: (await params).slug, by });
}
