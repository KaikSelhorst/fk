/** @jsxImportSource react */
// The same React page with no sound.
import { createRoot } from "react-dom/client";
import { set } from "./shared";
const App = () => (set({ play() {} }), null);
createRoot(document.getElementById("main")!).render(<App />);
