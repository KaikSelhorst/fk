// Fixtures for test/ssr.test.tsx: rendered on the server (a server build) and
// hydrated in the browser shim. Live reads are written as functions: the
// suite also runs without the compiler (FK_COMPILE=0).
import { context, Dynamic, ErrorBoundary, For, memo, signal, Suspense } from "fk";

export const count = signal(1);
export const items = signal(["a", "b"]);
export const on = signal(false);

export const Basic = (props: { title: string }) => (
  <div class="app" id={props.title}>
    <h1>Hello {props.title}!</h1>
    <p>count: {() => count.value} and {() => count.value * 2}</p>
    <button onClick={() => count.value++}>+</button>
    {() => ((on.value) ? <>
      <b>on</b>
    </> : <i>off</i>)}
    <ul>
      <For each={items}>{(it: string) => <li>{it}</li>}</For>
    </ul>
    <Child label="x" />
    {() => (count.value > 2 ? <em>big</em> : "small")}
  </div>
);

const Child = (p: { label: string }) => <span>{p.label}</span>;

// a memo shown next to other content, never read before hydration
export const base = signal(1);
export const tripled = memo(() => base.value * 3);
export const MemoText = () => (
  <p>
    <b>n</b> {tripled}
  </p>
);

// true/false on enumerated attributes: "true"/"false" (or yes/no), not ""
export const hidden = signal(true);
export const Enumerated = () => (
  <div draggable={true} spellcheck={false} translate={false} aria-hidden={() => hidden.value} aria-expanded={false} hidden={true} contenteditable>
    x
  </div>
);

// an object style's camelCase keys (as the browser's style[key] takes them), written as CSS names
export const Styled = () => <p style={{ fontSize: "20px", backgroundColor: "red", zIndex: 2, "--x": 1, WebkitLineClamp: 2, msFlex: 1, color: "blue" }}>a</p>;
export const SpreadInput = (p: { props: Record<string, unknown> }) => <input {...p.props} />;
export const SpreadTextarea = (p: { props: Record<string, unknown> }) => <textarea {...p.props} />;

/** Spreads of an expression (#422). */
export const spread = signal<Record<string, unknown> | null>({ title: "a", class: { x: true, y: false }, children: "kid" });
const Forwarded = (p: Record<string, unknown>) => <i {...p} />;
export const LiveSpread = () => (
  <p>
    <b class="base" {...spread.value} />
    <Forwarded lang="en" {...spread.value} />
  </p>
);

/** A pre's and a textarea's content that may start with a line feed (#35). */
export const Code = (p: { code: string }) => <pre>{p.code}</pre>;
export const Note = (p: { text: string }) => <textarea value={p.text} />;
export const DefaultNote = (p: { text: string }) => <textarea defaultValue={p.text} />;
export const DefaultAndValue = (p: { value: string }) => (
  <form>
    <input defaultValue="d" value={p.value} />
    <input type="checkbox" checked={false} defaultChecked />
    <textarea defaultValue="d" value={p.value} />
  </form>
);
export const TextTags = (p: { v: any }) => (
  <div>
    <textarea>{p.v}</textarea>
    <style>{p.v}</style>
    <textarea>- {p.v}</textarea>
  </div>
);
export const blank = signal<any>(null);
export const Nothing = () => (
  <div>
    <p>{blank.value}</p>
    <p>
      {blank.value}|{blank.value ?? true}
    </p>
    <p>
      {1} {blank.value}
    </p>
    <p>a{blank.value && "kk"}</p>
  </div>
);
export const NoteChild = (p: { text: string }) => <textarea>{p.text}</textarea>;
export const Fixed = () => <pre>&#10;x</pre>;
export const Made = (p: { code: string }) => <Dynamic component="pre">{p.code}</Dynamic>;

/** Rows from a list right in a <table>, which the build does not see (#36). */
export const Rows = (p: { rows: string[] }) => (
  <table>
    <For each={p.rows}>{(r) => <tr><td>{r}</td></tr>}</For>
  </table>
);
// the keys style takes in lowercase for a vendor, and float's (#220)
export const StyledVendors = () => <p style={{ cssFloat: "left", webkitLineClamp: 2, mozAppearance: "none" }}>a</p>;
/** Live children written right inside a provider, a boundary, a Suspense (#396). */
export const shown = signal(1);
const Tone = context("plain");
export const Inside = () => (
  <div>
    <Tone value="dark">
      <input />
      {shown.value} items
    </Tone>
    <Tone value="light">{shown.value > 1 && "many"}</Tone>
    <ErrorBoundary fallback="failed">{10 / shown.value}</ErrorBoundary>
    <Suspense fallback="wait">
      <b />
      {shown.value + 1}
    </Suspense>
  </div>
);

/** A text and attributes with line breaks as a form sends them, CRLF (#420). */
export const Breaks = (p: { text: string }) => (
  <div title={p.text}>
    <p>{p.text}</p>
    <b>- {p.text}</b>
    <input type="hidden" value={p.text} />
    <i {...{ title: p.text }}>{() => p.text}</i>
  </div>
);
