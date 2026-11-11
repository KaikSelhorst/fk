// The Lab's features, loaded on the server (the Lab's data is not in the browser's bundle).
import type { PageProps } from "fk/routes";
import { FEATURES } from "../../lab";
import { LabIndex } from "../../pages/lab";

export const load = () => FEATURES.map(({ slug, title, question, status, options }) => ({ slug, title, question, status, count: options.length }));

export default (p: PageProps<typeof load>) => (
  <main class="page-body">
    <LabIndex features={p.data} />
  </main>
);
