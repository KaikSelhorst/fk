"use client";
import { useState } from "react";

// the same page with no server function: what it costs is the difference
export function Plain() {
  const [n, setN] = useState(0);
  return (
    <>
      <button id="b" onClick={async () => setN((await Promise.resolve({ likes: n + 1 })).likes)}>Like</button>
      <p id="n">{n}</p>
    </>
  );
}
