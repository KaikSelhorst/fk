import { createSignal } from "solid-js";

// A server function (SolidStart: "use server"), the same in every app of bench/meta/fn.ts
let likes = 0;
const like = async (slug: string) => {
  "use server";
  return { slug, likes: ++likes };
};

export default function Like() {
  const [n, setN] = createSignal(0);
  return (
    <>
      <h1>Like</h1>
      <button id="b" onClick={async () => setN((await like("signals")).likes)}>Like</button>
      <p id="n">{n()}</p>
    </>
  );
}
