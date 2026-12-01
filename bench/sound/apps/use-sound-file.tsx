/** @jsxImportSource react */
// use-sound (React, over Howler.js), as its docs play a file: the hook's play, from a component.
import { createRoot } from "react-dom/client";
import useSound from "use-sound";
import { set } from "./shared";
const App = () => {
  const [play] = useSound("/click.wav");
  set({ play: () => play() });
  return null;
};
createRoot(document.getElementById("main")!).render(<App />);
