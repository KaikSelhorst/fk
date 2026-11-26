// One feature of the Lab and its options, loaded on the server.
import { error, prerender, type LoadArgs, type PageProps } from "fk/routes";
import { CRITERIA, FEATURES } from "../../lab";
import { LabFeature } from "../../pages/lab";

// each study a file (fk build, and --static for a static host): the list is all there is
export const paths = prerender<"/lab/[feature]">(() => FEATURES.map((f) => ({ feature: f.slug })), { only: true });

export const load = ({ params }: LoadArgs<"/lab/[feature]">) => {
  const feature = FEATURES.find((f) => f.slug === params.feature);
  if (feature === undefined) throw error({ message: "No such feature" }, 404);
  // the common criteria, then the feature's own
  return { feature, criteria: [...CRITERIA, ...(feature.criteria ?? [])] };
};

export default (p: PageProps<typeof load>) => (
  <main class="page-body">
    <LabFeature feature={p.data.feature} criteria={p.data.criteria} />
  </main>
);
