// The Lab's study of "A resource fetching a server function": /lab/resource-server-functions (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "resource-server-functions",
  title: "A resource fetching a server function",
  question: "A server function's call resolves { data } or { error, status }: what does a resource that fetches one hold, " +
    "and where does its error() go?",
  status: "built",
  chosen: "unwrap",
  criteria: [
    {
      key: "errors",
      label: "Errors",
      hint: "an error() the function gives reaches the resource's error state (ErrorBoundary, the error page)",
    },
  ],
  notes: [
    "Found reviewing the docs (2026-11-27): four of their examples fetched a server function in a resource. Before " +
      "the call resolved { data, error }, it gave the data and an error() rejected, the resource's error state (its " +
      "ErrorBoundary, the error page); after, the resource held { data } and an error() was a value no one looked " +
      "at, silently. The study of server functions had counted the destructure in a load, not in a resource.",
    "An error page reads a failure's status and body from a Response (instanceof Response): the resource fails " +
      "with the Response the call used to reject with, rebuilt from the error and its status; a plain { error, " +
      "status } would be a 500.",
    "Measured (gzip, a page of each kind, against the commit before): a page with neither +31 B, of which the " +
      "resource's hook 10 (the shared chunk has the resource: the router uses it) and the minifier's names the rest; " +
      "a page that calls a server function +147 B, of which the call's part 119 (the mark, the unwrap, the Response " +
      "rebuilt, and an import of the shared chunk the call module did not need before: ~30). The tests: the five " +
      "ways a fetcher is written typed (the call as the fetcher, async, a call in a value of one's own, a value of " +
      "one's own, anything else), in the browser and on the server.",
  ],
  options: [
    {
      id: "unwrap",
      name: "The resource holds a call's data, its error() its error",
      summary: "A call's result is marked (a WeakSet, and a symbol in its type only fk can name, optional so a plain object " +
        "still stands for one in a test): a resource whose fetcher gives one holds its data, and fails with its " +
        "error() as a Response (its status and body). The call module sets the resource's hook when a page has a " +
        "server function: an app with none pays the hook's check (10 B). From code, the call is { data, error } as " +
        "before.",
      code: `// the likes after the page shows: a number, its error() the error page's
const likes = resource(() => p.data.slug, countLikes);

// from code, the call as it is
const { data, error } = await countLikes(slug);`,
      pros: [
        "As before the change: resource(() => slug, countLikes)",
        "An error() reaches the error page and ErrorBoundary, as an endpoint's does",
        "Typed in every way the fetcher is written: the data, or what the fetcher made of it",
      ],
      cons: [
        "119 B on a page that calls a server function, used or not by a resource",
        "Two shapes for one call: { data, error } in code, the data in a resource (each where it is read)",
      ],
      cost: "+10 B for every app with a resource; +119 B for a page that calls a server function",
      scores: { dx: 5, performance: 5, size: 3, effort: 4, familiar: 5, errors: 5 },
      recommended: true,
    },
    {
      id: "as-is",
      name: "As the call resolves: { data, error } in the resource",
      summary: "Nothing in fk: the resource holds what the fetcher gives, the app unwraps it.",
      code: `const likes = resource(() => p.data.slug, async (slug) => {
  const { data, error } = await countLikes(slug);
  if (error) throw Response.json(error, { status: 500 });
  return data;
});`,
      pros: ["0 B in fk"],
      cons: [
        "Every resource fetching a server function writes the same five lines (in the app's bundle, each)",
        "An error() a fetcher forgets is a value no one shows: the error page never sees it",
      ],
      cost: "0 B in fk; the app's code at each resource",
      scores: { dx: 2, performance: 5, size: 4, effort: 5, familiar: 2, errors: 2 },
    },
    {
      id: "adapter",
      name: "An adapter: countLikes(slug).then(orThrow)",
      summary: "A function that unwraps a call (its data, or its error as a Response thrown), written where a resource needs it.",
      code: `import { orThrow } from "fk/routes";
const likes = resource(() => p.data.slug, (slug) => countLikes(slug).then(orThrow));`,
      pros: ["Only where it is used: ~90 B"],
      cons: ["A second way of reading a call (the study of server functions turned down .orThrow() for it: rule 1)"],
      cost: "~90 B where used, 0 elsewhere",
      scores: { dx: 3, performance: 5, size: 5, effort: 4, familiar: 3, errors: 5 },
    },
  ],
};
