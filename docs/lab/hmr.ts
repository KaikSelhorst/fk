// The Lab's study of "Hot updates in development": /lab/hmr (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "hmr",
  title: "Hot updates in development",
  question: "What happens in the browser when a file is saved?",
  status: "built",
  chosen: "components",
  options: [
    {
      id: "reload",
      name: "Restart and reload",
      summary: "The server starts again (~150 ms) and the page reloads: always right, the page's state is lost. fk did this " +
        "until hot components.",
      code: `fk dev server.tsx
# save → server restarted → page reloaded`,
      pros: ["Always consistent: server and browser run the new code", "Simple: ~150 ms"],
      cons: ["Loses what the page had: form input, scroll, open menus"],
      cost: "nothing in the app",
      scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 3 },
    },
    {
      id: "components",
      name: "Hot components",
      summary: "A saved component's instances are replaced in place; signals made outside it (a store) keep their values. " +
        "The server's modules load again in the same process (`bun --hot`).",
      code: `// save Counter.tsx: every <Counter /> re-renders with the new code,
// the store it reads keeps its value
export const Counter = () => <button onClick={inc}>{count.value}</button>;`,
      pros: [
        "State that lives in stores and signals stays",
        "Measured: 14 ms save → page, no reload (SvelteKit 21, Nuxt 22, SolidStart 68, Next.js 116)",
      ],
      cons: [
        "A component's own signals start again",
        "A module that exports a store with components reloads through its importers",
      ],
      cost: "development only: the hook is a branch removed from a production build",
      scores: { dx: 5, performance: 5, size: 5, effort: 2, familiar: 4 },
      recommended: true,
    },
    {
      id: "modules",
      name: "Bun's module hot reload",
      summary: "Use `import.meta.hot` per module: a module that accepts its update re-runs; others reload the page.",
      code: "if (import.meta.hot) import.meta.hot.accept();",
      pros: ["Built into Bun", "No framework code"],
      cons: ["Re-running a module re-creates its signals: state lost anyway", "Each module opts in"],
      cost: "nothing in production",
      scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 3 },
    },
  ],
};
