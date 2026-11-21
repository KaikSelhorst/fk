import { error, type LoadArgs, type PageProps } from "fk/routes";
import { db } from "../../lib/db";

export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => {
  const post = await db.post(params.slug);
  if (!post) throw error({ message: "No such post" }, 404);
  return post;
};

export default (p: PageProps<typeof load>) => (
  <article>
    <title>{p.data.title}</title>
    <h1>{p.data.title}</h1>
    <p>{p.data.body}</p>
  </article>
);
