import { Suspense } from "react";
import { getPost } from "../../../data";

async function Body({ slug }: { slug: string }) {
  const p = await getPost(slug);
  return p ? (
    <article>
      <h1>{p.title}</h1>
      <p>{p.body}</p>
    </article>
  ) : (
    <h1>Not found</h1>
  );
}

export default async function Post({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <Suspense fallback={<p>Loading the post…</p>}>
      <Body slug={slug} />
    </Suspense>
  );
}
