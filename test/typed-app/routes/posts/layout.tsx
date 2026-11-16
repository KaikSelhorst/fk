import type { PageProps } from "fk/routes";

// a layout's data, which the pages under it read by its key (useLayoutData)
export const load = async () => ({ categories: ["signals", "ssr"], since: new Date(0) });

export default (p: PageProps<typeof load>) => <section data-count={p.data.categories.length}>{p.children}</section>;
