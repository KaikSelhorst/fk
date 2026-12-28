// fk dev: which server an app gets. A page's is here; one rendered on the server's, in dev/ (a file per part).
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { clientOf, entry, flag, flags, routesRoot, ssr } from "./args";
import { devSSR } from "./dev/process";
import { serveSSR } from "./dev/server";
import { generate, routesOrStop } from "./generate";
import { appPluginPaths, checkTailwind } from "./plugins";
import { cannotListen, CLI, NO_SERVER, PLUGIN } from "./report";

/** fk dev: an app of routes/, a server entry, or a page. */
export async function dev(): Promise<void> {
  if (routesRoot !== null) {
    // the child writes the server and the client from routes/ (anew on each restart)
    const gen = join(routesRoot, ".fk");
    const files = { server: join(gen, "server.ts"), client: join(gen, "client.ts") };
    if (process.env.FK_SSR_CHILD) {
      // (a route's name fk cannot read: said, and the next rename in routes/ starts this again)
      routesOrStop(() => generate(routesRoot!));
      // a save: the routes written again (a load or a middleware added changes them)
      await serveSSR(files.server, files.client, () => generate(routesRoot!));
    } else await devSSR(files.server);
    return;
  }
  if (ssr) {
    const client = clientOf(entry);
    if (process.env.FK_SSR_CHILD) await serveSSR(entry, client);
    else await devSSR(entry);
    return;
  }
  // The dev server only loads bundler plugins from bunfig.toml, so the CLI
  // re-runs itself with a config that enables the fk compiler.
  if (!process.env.FK_DEV_SERVER) {
    // the entry's folder's bunfig.toml, as fk build reads it (fk dev sub/index.html: sub's)
    const dir = dirname(resolve(entry));
    const own = join(dir, "bunfig.toml");
    let config = own;
    // a config of our own lives in a temporary folder, removed on exit
    let temp: string | null = null;
    if (!existsSync(own) || dir !== process.cwd()) {
      // (the app's own plugins in it by their paths, from its folder: Bun reads this one from elsewhere)
      const plugins = existsSync(own) ? appPluginPaths(dir) : [];
      if (existsSync(own)) checkTailwind(dir, plugins, false);
      temp = mkdtempSync(join(tmpdir(), "fk-dev-"));
      config = join(temp, "bunfig.toml");
      writeFileSync(config, `[serve.static]\nplugins = [${[PLUGIN, ...plugins].map((p) => JSON.stringify(p)).join(", ")}]\nenv = "PUBLIC_*"\n`);
    } else {
      // the app's bunfig.toml: fk's plugin among its own (Tailwind's alone would leave JSX uncompiled)
      const listed = (Bun.TOML.parse(await Bun.file(own).text()) as { serve?: { static?: { plugins?: unknown } } }).serve?.static?.plugins;
      if (!Array.isArray(listed) || !listed.some((p) => typeof p === "string" && /^fk\/(dev-)?plugin$/.test(p)))
        console.warn(
          `\x1b[33mfk\x1b[0m bunfig.toml: fk expected "fk/plugin" in [serve.static] plugins and found ${Array.isArray(listed) ? JSON.stringify(listed) : "none"}: JSX is not compiled in dev without it. Add it before the others: plugins = ${JSON.stringify(["fk/plugin", ...(Array.isArray(listed) ? listed : [])])} (and env = "PUBLIC_*")`,
        );
      checkTailwind(process.cwd(), appPluginPaths(process.cwd()), false);
    }
    const child = Bun.spawn([process.execPath, `--config=${config}`, CLI, ...Bun.argv.slice(2)], {
      env: { ...process.env, FK_DEV_SERVER: "1" },
      stdio: ["inherit", "inherit", "inherit"],
    });
    // the server runs in the child: pass on every signal that stops this
    // process, or the child is left running with the port taken
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
    const code = await child.exited;
    if (temp !== null) rmSync(temp, { recursive: true, force: true });
    process.exit(code === NO_SERVER ? 1 : code);
  }
  const html = (await import(resolve(entry))).default;
  const port = Number(flag("port", "3000"));
  // only this machine unless asked: Bun.serve listens on every interface by default
  const hostname = flags.has("--host") ? "0.0.0.0" : "localhost";
  const server = (() => {
    try {
      return Bun.serve({ port, hostname, routes: { "/*": html }, development: { hmr: true, console: true } });
    } catch (e) {
      return cannotListen(e, port, hostname);
    }
  })();
  console.log(`\x1b[36mfk\x1b[0m dev → ${server.url}${flags.has("--host") ? " (reachable from the network)" : ""}`);
}
