import { url } from "fk/router";
import type { ErrorProps } from "fk/routes";

export default (p: ErrorProps<{ message: string }>) => {
  const loc = url();
  return (
    <main>
      <title>{p.status === 404 ? "Not found" : "Error"}</title>
      <h1>{p.status === 404 ? `Not found: ${loc.value.pathname}` : `Error ${p.status}`}</h1>
      {p.body?.message ? <p>{p.body.message}</p> : null}
    </main>
  );
};
