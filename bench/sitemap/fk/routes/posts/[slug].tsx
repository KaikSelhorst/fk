import type { PageProps } from "fk/routes";
export default (p: PageProps) => <h1>{p.params.slug}</h1>;
