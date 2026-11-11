import { Status } from "fk";
import type { PageProps } from "fk/routes";
import { db } from "../../lib/db";

export const load = ({ params }: { params: { slug?: string } }) => db.post(params.slug!);

export default (p: PageProps<typeof load>) => (
  <article>
    {p.data ? (
      <>
        <title>{p.data.title}</title>
        <h1>{p.data.title}</h1>
        <p>{p.data.body}</p>
      </>
    ) : (
      <>
        <Status code={404} />
        <h1>No such post</h1>
      </>
    )}
  </article>
);
