// What fk/router adds to an app (minified, gzip): the same small app without
// it (a ternary for the page) and with Router + Route + params. Both have
// plain <a href> links; with the router they are marked aria-current. Each app
// also has a live attribute and text, as real apps do: what the router shares
// with them is not counted as its own.
// Usage: bun experiments/router-size/size.ts
import { fk } from "../../../../src/build/plugin";

for (const f of ["without", "with"]) {
  const r = await Bun.build({
    entrypoints: [`${import.meta.dir}/${f}.tsx`],
    minify: true,
    target: "browser",
    plugins: [fk()],
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const t = await r.outputs[0]!.text();
  console.log(f.padEnd(8), `${t.length} B raw`.padStart(10), `${Bun.gzipSync(t).length} B gzip`.padStart(12));
}
