// Resources for test/ssr.test.tsx: loaded on the server, sent to the browser.
import { resource, signal, Suspense } from "fk";

export const loads = { n: 0 };
export const id = signal(1);

const User = () => {
  const user = resource(id, async (id: number) => {
    loads.n++;
    await new Promise((r) => setTimeout(r, 5));
    return { name: `user ${id}`, tags: ["a", "<b>"] };
  });
  return (
    <section>
      <h2>{() => user.value?.name ?? "loading"}</h2>
      <p>{() => user.value?.tags.join(",")}</p>
    </section>
  );
};

export const Data = () => (
  <div>
    <Suspense fallback={<p>loading…</p>}>
      <User />
    </Suspense>
  </div>
);
