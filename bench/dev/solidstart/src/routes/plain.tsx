import { createSignal } from "solid-js";

// the same page with no server function: what it costs is the difference
export default function Plain() {
  const [n, setN] = createSignal(0);
  return (
    <>
      <h1>Like</h1>
      <button id="b" onClick={async () => setN((await Promise.resolve({ likes: n() + 1 })).likes)}>Like</button>
      <p id="n">{n()}</p>
    </>
  );
}
