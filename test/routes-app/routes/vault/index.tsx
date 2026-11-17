import type { LoadArgs, PageProps } from "fk/routes";

export const load = ({ locals }: LoadArgs) => ({ member: locals.member as string });

export default (p: PageProps<typeof load>) => (
  <main>
    <h1>Vault of {p.data.member}</h1>
  </main>
);
