import { error, type HandlerArgs } from "fk/routes";
import { db, sessions } from "../../../lib/db";

export const GET = async ({ params, request }: HandlerArgs<"/api/me/[slug]">) => {
  const user = await sessions.get(request);
  if (!user) return error({ code: "AUTH", message: "sign in" }, 401);
  if (params.slug === "secret") return error({ code: "FORBIDDEN" }, 403);
  return db.post(params.slug);
};
