import type { PageProps } from "fk/routes";
import { getPost } from "../../data";

export const load = ({ params }: { params: { slug?: string } }) => getPost(params.slug!);

export default (p: PageProps<typeof load>) =>
  p.data ? (
    <article>
      <h1>{p.data.title}</h1>
      <p>{p.data.body}</p>
    </article>
  ) : (
    <h1>Not found</h1>
  );
