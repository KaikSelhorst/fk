"use client";
import { useState } from "react";
import { like } from "./actions";

export function Like() {
  const [n, setN] = useState(0);
  return (
    <>
      <button id="b" onClick={async () => setN((await like("signals")).likes)}>Like</button>
      <p id="n">{n}</p>
    </>
  );
}
