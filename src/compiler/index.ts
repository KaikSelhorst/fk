// fk JSX compiler (run by the Bun plugin, src/build/plugin.ts). It does two things:
//
// - keeps every JSX expression live: expressions that may read a signal are
//   passed to the runtime as getters (live.ts), component props as getters
//   (codegen.ts), and destructured props are rewritten as reads of the props
//   object (props.ts);
// - turns static markup into templates, parsed once and cloned (codegen.ts).
//
// When in doubt, it does not compile: anything it cannot handle (spread props,
// nesting the HTML parser would restructure, parse errors…) is left as plain
// JSX, which Bun compiles through fk's JSX runtime.
//
//   scanner.ts   finds the JSX in JS/TS code and parses it (jsx.ts)
//   codegen.ts   emits templates, component calls and fragments
//   live.ts      which expressions stay live
//   props.ts     rewrites destructured component props
//   html.ts      what the HTML parser does with markup

import { Bail } from "./props";
import { Scanner } from "./scanner";

export interface CompileOptions {
  /** Module the runtime helpers are imported from. */
  module?: string;
  /** Receives warnings (e.g. props a component destructures but cannot keep live). */
  warn?: (message: string) => void;
  /** Compiles for the server: templates become string builders (see src/server/dom.ts). */
  ssr?: boolean;
  /**
   * Marks each `<a href>` for fk/router (the link to the current page gets
   * `aria-current`; default: true). Off for an app without the router: its
   * links then carry nothing for it.
   */
  links?: boolean;
  /**
   * The deploy base (fk build --base: "/repo"): an absolute path written in
   * a URL attribute (`href="/style.css"`) gets it, at compile time.
   */
  base?: string;
  /** Whether an import with no extension is of a data file (`"./config"`, for config.json): fk build's, which looks for it. */
  data?: (spec: string) => boolean;
}

export function compile(source: string, options: CompileOptions = {}): string {
  // a component whose destructured props turn out not to be rewritable is
  // skipped: compile again without it (rare, and compiling is fast)
  const skip = new Set<number>();
  for (;;) {
    try {
      const scanner = new Scanner(source, options.module ?? "fk", skip, options.ssr, options.links ?? true, options.base ?? "", options.data);
      const out = scanner.run();
      for (const w of scanner.props.warnings) options.warn?.(w);
      if (!options.ssr) for (const w of scanner.warnings) options.warn?.(w);
      if (options.warn !== undefined && !options.ssr) for (const w of formWarnings(source)) options.warn(w);
      return out;
    } catch (e) {
      if (!(e instanceof Bail) || skip.has(e.at)) throw e;
      skip.add(e.at);
      options.warn?.(`fk: ${e.component} destructures props it ${e.reason}; they are read once, not kept live (line ${e.line})`);
    }
  }
}

/**
 * A form the browser posts itself (`method="post"`) with a file input and
 * no `enctype`: the browser sends the file's name, not its bytes. Said at
 * build time (fk dev, fk build), as the line it is on. A form sent from
 * code (`onSubmit`, a FormData) needs none: not said.
 */
function formWarnings(source: string): string[] {
  const out: string[] = [];
  for (let at = source.indexOf("<form"); at !== -1; at = source.indexOf("<form", at + 5)) {
    if (/[\w-]/.test(source[at + 5] ?? "")) continue;
    // the opening tag's end: its `>` outside braces (attributes' expressions) and quotes
    let k = at + 5;
    for (let depth = 0, quote = ""; k < source.length; k++) {
      const c = source[k]!;
      if (quote !== "") {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    const close = source.indexOf("</form>", k);
    if (close === -1) break;
    const attrs = source.slice(at + 5, k);
    if (!/\bmethod=\{?\s*["']post["']/i.test(attrs) || /\benctype=/.test(attrs) || !/<input\b[^>]*\btype=["']file["']/.test(source.slice(k, close))) continue;
    out.push(
      `fk: a <form method="post"> with a file input and no enctype (line ${source.slice(0, at).split("\n").length}): posted by the browser, it sends the file's name, not its bytes. Add enctype="multipart/form-data" to the <form>`,
    );
  }
  return out;
}
