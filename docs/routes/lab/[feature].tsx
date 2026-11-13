// One feature of the Lab and its options, loaded on the server.
import { Status } from "fk";
import type { PageProps } from "fk/routes";
import { CRITERIA, FEATURES } from "../../lab";
import { LabFeature } from "../../pages/lab";

export const load = ({ params }: { params: { feature?: string } }) => {
  const feature = FEATURES.find((f) => f.slug === params.feature) ?? null;
  // the common criteria, then the feature's own
  return { feature, criteria: [...CRITERIA, ...(feature?.criteria ?? [])] };
};

export default (p: PageProps<typeof load>) => (
  <main class="page-body">
    {() =>
      p.data.feature ? (
        <LabFeature feature={p.data.feature} criteria={p.data.criteria} />
      ) : (
        <>
          <title>Not found · Lab · fk</title>
          <Status code={404} />
          <h1>No such feature</h1>
        </>
      )
    }
  </main>
);
