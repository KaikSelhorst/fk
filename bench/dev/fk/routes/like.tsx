import { signal } from "fk";
import { server } from "fk/routes";

// A server function (fk: server()), the same in every app of bench/meta/fn.ts
let likes = 0;
const like = server(async (slug: string) => ({ slug, likes: ++likes }));

export default () => {
  const n = signal(0);
  return (
    <>
      <h1>Like</h1>
      <button id="b" onClick={async () => {
        const { data } = await like("signals");
        if (data) n.value = data.likes;
      }}>Like</button>
      <p id="n">{n}</p>
    </>
  );
};
