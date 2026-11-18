import { signal } from "fk";

// the same page with no server function: what it costs is the difference
export default () => {
  const n = signal(0);
  return (
    <>
      <h1>Like</h1>
      <button id="b" onClick={async () => (n.value = (await Promise.resolve({ likes: n.value + 1 })).likes)}>Like</button>
      <p id="n">{n}</p>
    </>
  );
};
