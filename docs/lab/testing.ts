// The Lab's study of "Testing components and routes": /lab/testing (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "testing",
  title: "Testing components and routes",
  question: "How does an app test a component (render it, find an element, act on it, check what it shows) and a route (its " +
    "load, an endpoint, a server function)?",
  status: "studying",
  criteria: [
    { key: "speed", label: "Speed", hint: "how many tests a second" },
    { key: "fidelity", label: "Fidelity", hint: "how close to a real browser (selectors, events, CSS, layout)" },
  ],
  notes: [
    "Set aside (2026-11-23): the recommended option was built, happy-dom and Testing Library as fk's dev " +
      "dependencies and an app's optional ones, and taken out: fk takes no dependency, not even for development or " +
      "as an optional peer. What remains possible without one (fk's own DOM, the option rated lowest) is not worth " +
      "its upkeep for now. Measured on the way, happy-dom 21: no layout (a 100 px box is 0), no " +
      "`document.getAnimations()`, no view transitions, no popover; IntersectionObserver and ResizeObserver that " +
      "never call back; its HTML parser unlike a browser's (no `<tbody>` added, `<p><div>` split otherwise), which " +
      "fk's templates depend on.",
    "Today: `bun test` compiles fk's JSX once a preload the app writes loads fk's plugin (the CLI guide's Tests " +
      "section). There is no DOM: an app adds one itself, and nothing renders a component, finds an element or " +
      "cleans up between tests. fk's own tests run on test/dom-shim.ts (519 lines, no selectors, no styles): fast, " +
      "but not an app's DOM.",
    "Bun's way (its docs, DOM testing): happy-dom registered in a preload (`@happy-dom/global-registrator`), " +
      "Testing Library's queries (`@testing-library/dom`: by role, by text, by label), its cleanup after each test. " +
      "One trap the docs name: a preload that imports Testing Library statically runs it before the DOM exists " +
      "(await import after register()). Bun 1.5.0 has an option of its own for it: `bun test --environment=happy-dom` " +
      "(or jsdom), the package still installed but no preload to write. With it an app tests a component with no " +
      "dependency of fk's (the installation guide's Tests section: jsdom, a click, the text read right after); " +
      "jsdom parses HTML as a browser does, which fk's templates depend on.",
    "fk needs no `act()`: a signal's write updates the DOM before it returns, so a test reads the page right after " +
      "a click. Only what is async waits (a resource, a lazy component, a server function): awaiting it, or Testing " +
      "Library's `findBy…`.",
    "The server side is plain HTTP: a load, an endpoint, a middleware or a server function answers a `Request` " +
      "with a `Response`. A test can ask the app's routes in-process, no server started (the handler `.fk/server.ts` " +
      "exports), as fk's own CLI tests do with a built server.",
    "The experiment that decides: the same tests (a counter, a form with an error, a list's row added and removed, " +
      "a resource behind Suspense, a page's load and an endpoint) written with each option and with Solid's, Vue's, " +
      "Svelte's and React's testing libraries: lines and setup files, the time for 100 tests, and what a mistake " +
      "does (a test left mounted, an update not awaited: an error, or a pass that should fail).",
  ],
  frameworks: [
    {
      name: "Solid",
      code: `import { render, screen, fireEvent } from "@solidjs/testing-library";

test("counts", async () => {
  render(() => <Counter />);
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeTruthy();
});`,
      complaints: [
        "Vitest's config to get right: Solid's Vite plugin, the browser and development conditions, Solid inlined " +
          "(two copies of Solid otherwise)",
        "The component passed as a function (`() => <Counter />`), unlike the others",
      ],
    },
    {
      name: "Vue",
      code: `import { mount } from "@vue/test-utils";

test("counts", async () => {
  const wrapper = mount(Counter);
  await wrapper.find("button").trigger("click");
  expect(wrapper.text()).toContain("Clicks: 1");
});`,
      complaints: [
        "Updates are async: every change awaited (`await trigger`, `nextTick`), forgotten, the test reads the old DOM",
        "A wrapper API of its own beside the DOM's; stubs for child components",
      ],
    },
    {
      name: "Svelte",
      code: `import { render, screen, fireEvent } from "@testing-library/svelte";

test("counts", async () => {
  render(Counter);
  await fireEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeTruthy();
});`,
      complaints: [
        "Vitest's config: the browser condition, or Svelte's server build runs (`mount` not available on the server)",
        "Runes in a test file only in `.svelte.test.ts`; updates flushed with `await tick()` / `flushSync`",
      ],
    },
    {
      name: "React",
      code: `import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

test("counts", async () => {
  render(<Counter />);
  await userEvent.click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeInTheDocument();
});`,
      complaints: [
        "\"not wrapped in act(...)\": an update after the test thought it was done; `waitFor` misused to hide it",
        "Cleanup automatic only when the setup loads it: tests that see the previous one's DOM",
      ],
    },
  ],
  options: [
    {
      id: "fk-test",
      name: "`fk/test`: render with cleanup, Testing Library's queries, the routes in-process",
      summary: "One preload for bun test (`fk/test/setup`: fk's compiler and happy-dom, in the right order) and a small " +
        "module: `render(jsx)` mounts into the page and is unmounted after each test; the queries and events are " +
        "Testing Library's (the standard ones, `screen`), re-exported. `request(path, init)` asks the app's routes " +
        "in-process (pages, loads, endpoints, middleware, server functions) and gives the Response. Nothing of it in " +
        "an app's bundle.",
      code: `# bunfig.toml
[test]
preload = ["fk/test/setup"]

// Counter.test.tsx
import { test, expect } from "bun:test";
import { render, screen, click } from "fk/test";

test("counts", () => {
  render(<Counter />);
  click(screen.getByRole("button"));
  expect(screen.getByText("Clicks: 1")).toBeTruthy(); // no await: the DOM is already updated
});

// routes.test.ts
import { request } from "fk/test";

test("a post", async () => {
  const res = await request("/api/posts/signals");
  expect(await res.json()).toMatchObject({ title: "Signals, not re-renders" });
});`,
      pros: [
        "One line of setup, the order trap handled",
        "The queries everyone knows (by role, by text), not an API of fk's",
        "No act(), no awaiting a click: fk's updates are done when the write returns",
        "The server side tested as HTTP, no server to start or stop",
      ],
      cons: [
        "happy-dom and @testing-library/dom as the app's dev dependencies",
        "happy-dom is not a browser: no layout, no CSS animations",
        "A module to keep in step with Testing Library's",
      ],
      cost: "0 B in an app's bundle; dev dependencies happy-dom (~2 MB) and @testing-library/dom",
      scores: { dx: 5, performance: 4, size: 5, effort: 3, familiar: 5, speed: 4, fidelity: 3 },
      recommended: true,
    },
    {
      id: "guide",
      name: "A guide only: happy-dom, Testing Library and fk's render",
      summary: "No module: the docs show the preload (fk's plugin, happy-dom) and a test with fk's own `render`, Testing " +
        "Library's `screen`, and the cleanup written by hand.",
      code: `afterEach(() => (dispose?.(), (document.body.innerHTML = "")));

test("counts", () => {
  const root = document.body.appendChild(document.createElement("div"));
  dispose = render(() => <Counter />, root);
  screen.getByRole("button").click();
  expect(screen.getByText("Clicks: 1")).toBeTruthy();
});`,
      pros: ["Nothing to build or keep", "Every part is a known tool"],
      cons: [
        "Each app writes the same setup and cleanup (and the preload's import order trap)",
        "No way to test the routes without starting a server",
      ],
      cost: "0 B; the same dev dependencies",
      scores: { dx: 3, performance: 4, size: 5, effort: 5, familiar: 4, speed: 4, fidelity: 3 },
    },
    {
      id: "own-dom",
      name: "fk's own DOM and queries",
      summary: "fk's test DOM (test/dom-shim.ts) made public, with queries of its own: no dependency, the fastest.",
      code: `import { render, find, click } from "fk/test";

test("counts", () => {
  const page = render(<Counter />);
  click(find(page, "button"));
  expect(page.text()).toContain("Clicks: 1");
});`,
      pros: ["No dependency", "The fastest tests"],
      cons: [
        "A DOM that is not one: selectors, attributes and events missing until an app needs them",
        "Queries of fk's own, not Testing Library's",
        "A whole DOM to keep",
      ],
      cost: "0 B; a DOM to maintain",
      scores: { dx: 2, performance: 5, size: 5, effort: 1, familiar: 2, speed: 5, fidelity: 1 },
    },
    {
      id: "browser",
      name: "In a real browser",
      summary: "Tests run in a browser (Chromium, through the DevTools protocol fk's benchmarks already use): real CSS, " +
        "layout, animations and events.",
      code: `import { test, expect } from "fk/test/browser";

test("counts", async ({ page }) => {
  await page.render(<Counter />);
  await page.click("button");
  expect(await page.text("p")).toBe("Clicks: 1");
});`,
      pros: ["What the user gets: layout, CSS, animations, focus", "Catches what a fake DOM cannot"],
      cons: [
        "Seconds where the others take milliseconds",
        "A browser on the machine and in CI",
        "Every step awaited across a process",
      ],
      cost: "0 B; a browser to install",
      scores: { dx: 3, performance: 2, size: 5, effort: 2, familiar: 3, speed: 1, fidelity: 5 },
    },
  ],
};
