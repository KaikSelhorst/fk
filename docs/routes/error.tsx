// What shows when a page fails: an unknown path, a guide or a feature that does not exist (their loads' 404).
import { A } from "fk/router";
import type { ErrorProps } from "fk/routes";

export default (p: ErrorProps<{ message: string }>) => (
  <main class="page-body">
    <title>{p.status === 404 ? "Not found · fk" : "Error · fk"}</title>
    <h1>{p.status === 404 ? (p.body?.message ?? "Not found") : "Something went wrong"}</h1>
    <p>
      <A href="/">Back home</A>
    </p>
  </main>
);
