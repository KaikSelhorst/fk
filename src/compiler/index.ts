// fk JSX compiler (run by the Bun plugin, src/plugin.ts). It does two things:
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
}

export function compile(source: string, options: CompileOptions = {}): string {
  // a component whose destructured props turn out not to be rewritable is
  // skipped: compile again without it (rare, and compiling is fast)
  const skip = new Set<number>();
  for (;;) {
    try {
      const scanner = new Scanner(source, options.module ?? "fk", skip, options.ssr, options.links ?? true);
      const out = scanner.run();
      for (const w of scanner.props.warnings) options.warn?.(w);
      return out;
    } catch (e) {
      if (!(e instanceof Bail) || skip.has(e.at)) throw e;
      skip.add(e.at);
      options.warn?.(`fk: ${e.component} destructures props it ${e.reason}; they are read once, not kept live (line ${e.line})`);
    }
  }
}
