import Link from "next/link";
import { listPosts } from "../data";

// rendered on each request, as in the other apps (Next.js would otherwise render it once, at build time)
export const dynamic = "force-dynamic";

export default async function Home() {
  const posts = await listPosts();
  return (
    <>
      <title>blog</title>
      <h1>Posts</h1>
      <ul className="posts">
        {posts.map((p) => (
          <li key={p.slug}>
            <Link href={`/posts/${p.slug}`}>{p.title}</Link>
            <p>{p.summary}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
