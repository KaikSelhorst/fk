// The benchmarks: their numbers are the repository's (benchmarks.json), the same until the next build,
// so the page is a file written once (rendering it took 11 ms a request on Bun, more on Workers).
import { prerender } from "fk/routes";
import { Benchmarks } from "../pages/benchmarks";

export const paths = prerender();

export default () => (
  <main class="page-body">
    <Benchmarks />
  </main>
);
