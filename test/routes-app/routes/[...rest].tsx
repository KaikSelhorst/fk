import { Status } from "fk";

export default (p: { params: { rest?: string } }) => (
  <main>
    <title>Not found</title>
    <Status code={404} />
    <h1>Not found: /{p.params.rest}</h1>
  </main>
);
