// fk check.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { format as formatArgs } from "node:util";
import { formatProblems, fromBuild, habits, type Problem, sorted } from "./problems";
import { fk } from "../build/plugin";
import { clientOf, deployBase, entry, flags, routesRoot, ssr } from "./args";
import { clientBuild, noPrivateKey } from "./client";
import { generate } from "./generate";
import { appPlugins } from "./plugins";
import { setChecking, Stopped } from "./report";

/** The app's own modules under `dir` (not node_modules, a dot folder, dist/ or public/), to read for other frameworks' habits. */
function appModules(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith(".") || e.name === "node_modules" || e.name === "dist" || e.name === "public") continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) appModules(p, out);
    else if (/\.[cm]?[jt]sx?$/.test(e.name) && !e.name.endsWith(".d.ts")) out.push(p);
  }
  return out;
}

/**
 * fk check: the app built as fk build builds it, no build written (the
 * routes' types are, as fk dev writes them): the compiler's errors and
 * warnings, the routes', the server functions', an import that is not
 * there; and its modules read for other frameworks' habits. The list
 * printed (--json: as JSON), exit 1 on an error.
 */
export async function check(): Promise<never> {
  const root = routesRoot ?? dirname(resolve(entry));
  const problems: Problem[] = [];
  const t0 = performance.now();
  setChecking(true);
  // fk's warnings (a route, a locale, Tailwind), written as "fk <message>": collected
  const consoleWarn = console.warn;
  console.warn = (...a: unknown[]) => {
    const text = formatArgs(...a).replace(/\x1b\[[0-9;]*m/g, "").replace(/^fk /, "");
    problems.push(fromBuild({ message: text, level: "warning" }, root));
  };
  const warn = (file: string, message: string) => problems.push(fromBuild({ message: `${file}: ${message}`, level: "warning" }, root));
  /** A build's messages, a failed one's thrown or returned (Bun's `throw` option either way). */
  const build = async (run: () => Promise<Bun.BuildOutput>) => {
    try {
      const r = await run();
      for (const log of r.logs) if (log.level === "error" || log.level === "warning") problems.push(fromBuild(log as never, root));
    } catch (e) {
      const logs = e instanceof AggregateError ? e.errors : [e];
      for (const log of logs) problems.push(fromBuild(log instanceof Error || typeof log === "object" ? (log as never) : { message: String(log) }, root));
    }
  };
  try {
    let server: string | undefined;
    let client: string | undefined;
    if (routesRoot !== null) {
      try {
        ({ server, client } = generate(routesRoot, true));
      } catch (e) {
        if (!(e instanceof Stopped || (e instanceof Error && e.message.startsWith("routes/")))) throw e;
        problems.push(fromBuild({ message: e.message }, root));
      }
    } else if (ssr) {
      server = entry;
      client = clientOf(entry);
    }
    if (client !== undefined) await build(() => clientBuild(client, true, undefined, root, warn, false, server));
    if (server !== undefined)
      await build(() =>
        Bun.build({ entrypoints: [server], target: "bun", define: { "process.env.NODE_ENV": '"production"' }, env: "PUBLIC_*", plugins: [fk({ ssr: true, root, base: deployBase, warn })] }),
      );
    if (!ssr)
      await build(async () =>
        noPrivateKey(await Bun.build({ entrypoints: [entry], target: "browser", splitting: true, metafile: true, define: { "process.env.NODE_ENV": '"production"', "process.env.FK_BROWSER": '"1"' }, env: "PUBLIC_*", plugins: [fk({ warn }), ...(await appPlugins(root, true))] })),
      );
  } catch (e) {
    if (!(e instanceof Stopped)) throw e;
    problems.push(fromBuild({ message: e.message }, root));
  } finally {
    console.warn = consoleWarn;
    setChecking(false);
  }
  // the habits first: one is the cause of the build's error at its line (useState imported from fk)
  const found: Problem[] = [];
  for (const file of appModules(root)) found.push(...habits(readFileSync(file, "utf8"), relative(root, file).replaceAll("\\", "/")));
  const list = sorted([...found, ...problems]);
  const errors = list.filter((p) => p.level === "error").length;
  if (flags.has("--json")) console.log(JSON.stringify({ ok: errors === 0, errors, warnings: list.length - errors, problems: list }, null, 2));
  else console.log(formatProblems(list, process.stdout.isTTY === true) + (list.length === 0 ? ` (${(performance.now() - t0).toFixed(0)}ms)` : ""));
  process.exit(errors > 0 ? 1 : 0);
}
