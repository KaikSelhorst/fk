// The posts' middleware: a reader, or the login page.
import { redirect, type MiddlewareArgs } from "fk/routes";

export default ({ request, locals }: MiddlewareArgs<"/posts/middleware">) => {
  const reader = request.headers.get("x-reader");
  if (reader === null) return redirect("/login");
  return { reader, since: locals.requestId };
};
