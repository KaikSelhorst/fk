import type { LoadArgs, PageProps } from "fk/routes";
import { db } from "../../lib/db";

export const load = ({ params }: LoadArgs<"/posts/[slug]">) => db.post(params.slug);

export default (p: PageProps<typeof load>) => (
  <h1>
    {p.data.title} {p.params.slug}
  </h1>
);
