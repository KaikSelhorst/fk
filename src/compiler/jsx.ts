// The JSX tree the scanner parses and the code generator emits. Expression
// code (attribute values, `{…}` children) is already-scanned JavaScript.

export type Attr =
  | { kind: "string"; name: string; raw: string; value: string; ws: string }
  | { kind: "expr"; name: string; code: string; ws: string; at?: number }
  | { kind: "bool"; name: string; ws: string }
  | { kind: "spread"; code: string; ws: string };

export type Child =
  | { kind: "text"; raw: string }
  | { kind: "empty"; raw: string }
  | { kind: "expr"; code: string; at?: number }
  | JSXNode;

export interface ElementNode {
  kind: "element";
  name: string;
  attrs: Attr[];
  children: Child[];
  selfClosing: boolean;
  /** raw text between the last attribute and `>` / `/>` */
  tail: string;
  start: number;
  end: number;
}

export interface FragmentNode {
  kind: "fragment";
  children: Child[];
  start: number;
  end: number;
}

export type JSXNode = ElementNode | FragmentNode;

/** The JSX cannot be compiled: it is left as written, for Bun's JSX runtime. */
export class ParseError extends Error {}
