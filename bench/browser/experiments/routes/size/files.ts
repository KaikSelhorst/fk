// the same pages as route files (what fk generates in .fk/client.ts)
import { hydrate } from "fk";
import { FileRouter, preloadRoutes } from "fk/internal/routes";
const page = (title: string) => ({ default: (p: { data: { title: string } }) => p.data.title });
const routes = [
  { id: "0", kind: "layout" as const, dir: [], seg: "", load: false, mod: () => Promise.resolve({ default: (p: { children?: any }) => p.children }) },
  { id: "1", kind: "page" as const, dir: [], seg: "", load: true, mod: () => Promise.resolve(page("home")) },
  { id: "2", kind: "page" as const, dir: ["posts"], seg: ":slug", load: true, mod: () => Promise.resolve(page("post")) },
];
await preloadRoutes(routes);
hydrate(() => FileRouter({ routes }));
