// One feature of the Lab and its options, loaded on the server.
import { error, prerender, type LoadArgs, type PageProps } from "fk/routes";
import { LabFeature } from "../../pages/lab";

// The Lab is where fk is designed: in fk dev only. A build writes none of it (the list is all
// there is: built, every study is a 404), and the studies are imported where only fk dev reaches,
// so the server carries none of their data.
export const paths = prerender<"/lab/[feature]">(
  async () => (process.env.NODE_ENV === "production" ? [] : (await import("../../lab")).FEATURES.map((f) => ({ feature: f.slug }))),
  { only: true },
);

export const load = async ({ params }: LoadArgs<"/lab/[feature]">) => {
  // (a condition the build folds as it reads the file: the import is gone before the bundler looks for modules)
  const lab = process.env.NODE_ENV === "production" ? null : await import("../../lab");
  const feature = lab?.FEATURES.find((f) => f.slug === params.feature);
  if (lab === null || feature === undefined) throw error({ message: "No such feature" }, 404);
  // the common criteria, then the feature's own
  return { feature, criteria: [...lab.CRITERIA, ...(feature.criteria ?? [])] };
};

export default (p: PageProps<typeof load>) => (
  <main class="page-body">
    <LabFeature feature={p.data.feature} criteria={p.data.criteria} />
  </main>
);
