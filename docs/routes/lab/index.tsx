// The Lab's features, loaded on the server (the Lab's data is not in the browser's bundle).
import { error, prerender, type PageProps } from "fk/routes";
import { LabIndex } from "../../pages/lab";

// in fk dev only: a build writes no Lab (a 404), and carries none of its data (see [feature].tsx)
export const paths = prerender<"/lab">(() => (process.env.NODE_ENV === "production" ? [] : [{}]), { only: true });

export const load = async () => {
  // (in fk dev only: see [feature].tsx)
  const lab = process.env.NODE_ENV === "production" ? null : await import("../../lab");
  if (lab === null) throw error({ message: "No Lab here" }, 404);
  return lab.FEATURES.map(({ slug, title, question, status, options }) => ({ slug, title, question, status, count: options.length }));
};

export default (p: PageProps<typeof load>) => (
  <main class="page-body">
    <LabIndex features={p.data} />
  </main>
);
