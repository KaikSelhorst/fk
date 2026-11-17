// The vault's middleware: every request under /vault (its page, the page's
// data, its endpoint) needs `cookie: member=…`; the member is its locals.
// Every answer under it says so (onResponse), a redirect too.
import type { MiddlewareArgs } from "fk/routes";
import { redirect } from "fk/routes";

export default ({ request, onResponse }: MiddlewareArgs) => {
  onResponse((response) => response.headers.set("x-vault", String(response.status)));
  const member = request.headers.get("cookie")?.match(/member=(\w+)/)?.[1];
  if (member === undefined) throw redirect("/about");
  return { member };
};
