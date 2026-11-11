import { Status } from "fk";
import { A } from "fk/router";

export default () => (
  <main class="page-body">
    <title>Not found · fk</title>
    <Status code={404} />
    <h1>Not found</h1>
    <p>
      <A href="/">Back home</A>
    </p>
  </main>
);
