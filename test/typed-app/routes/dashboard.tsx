import { redirect, type LoadArgs, type PageProps } from "fk/routes";
import { sessions } from "../lib/db";

export const load = async ({ request }: LoadArgs<"/dashboard">) => {
  const user = await sessions.get(request);
  if (!user) throw redirect("/login");
  return { user };
};

export default (p: PageProps<typeof load>) => <h1>dashboard {p.data.user.id}</h1>;
