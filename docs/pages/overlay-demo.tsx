// The Error pages guide's live demo: fk dev's error overlay itself (src/dev-overlay.ts), shown with an example error.
// In fk dev, the same script is on every page and fk dev sends it the server's errors; here a button does.
import { overlay, type DevError } from "../../src/dev-overlay";

const LOAD: DevError = {
  kind: "request",
  title: "Server error",
  where: "GET /posts/signals",
  message: "the database is down",
  file: "routes/posts/[slug].tsx",
  line: 5,
  column: 11,
  frame: [
    { n: 3, text: "export const load = async ({ params }: LoadArgs<\"/posts/[slug]\">) => {" },
    { n: 4, text: "  const post = await db.post(params.slug);" },
    { n: 5, text: "  if (!db.ready) throw new Error(\"the database is down\");", at: true },
    { n: 6, text: "  return post;" },
    { n: 7, text: "};" },
  ],
  stack: [
    { fn: "load", file: "routes/posts/[slug].tsx", line: 5, column: 11, app: true },
    { fn: "run", file: "node_modules/fk/src/routes.ts", line: 683, column: 14, app: false },
    { fn: "serverLoad", file: "node_modules/fk/src/routes.ts", line: 693, column: 31, app: false },
    { fn: "load", file: "node_modules/fk/src/resource.ts", line: 269, column: 11, app: false },
  ],
};

const SAVE: DevError = {
  kind: "load",
  title: "The server's code failed to load",
  where: "a save (the last code that loaded still answers)",
  message: 'Expected ")" but found end of file',
  file: "routes/api/likes.ts",
  line: 1,
  column: 39,
  frame: [
    { n: 1, text: "export const GET = () => ({ likes: 3 }", at: true },
    { n: 2, text: "" },
  ],
};

let ready = false;
const show = (e: DevError) => {
  // (the overlay's listeners, once: as fk dev's page has them)
  if (!ready) {
    overlay();
    ready = true;
  }
  dispatchEvent(new CustomEvent("fk:error", { detail: e }));
};

export const ErrorOverlayDemo = () => (
  <figure class="demo">
    <div class="demo-stage demo-one">
      <p class="demo-empty">fk dev's overlay, as a server error shows it. Esc or its button closes it.</p>
    </div>
    <figcaption>
      <p class="diagram-step">A live demo: the overlay's own code, given an example error.</p>
      <div class="diagram-controls">
        <button type="button" onClick={() => show(LOAD)}>
          A load that throws
        </button>
        <button type="button" onClick={() => show(SAVE)}>
          A save that does not load
        </button>
      </div>
    </figcaption>
  </figure>
);
