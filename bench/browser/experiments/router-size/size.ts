// What fk/router adds to an app (minified, gzip): the same small app without
// it (a Show for the page), with Router + Route + useParams, and with <A> too.
// Each app also has a live attribute and text, as real apps do: what <A>
// shares with them is not counted as its own.
// Usage: bun experiments/router-size/size.ts
import { fk } from "../../../../src/plugin";

for (const f of ["without", "noa", "with"]) {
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
