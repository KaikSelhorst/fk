// Untrusted values rendered on the server, for test/security.test.tsx.
import { Dynamic, resource, signal, Suspense } from "fk";

/** An object from data (a CMS, JSON) spread on an element. */
export const Spread = (p: { props: Record<string, unknown> }) => <div {...p.props}>x</div>;

/** An object style with values, or keys, from data; a property of the app's after them. */
export const ObjectStyle = (p: { style: Record<string, unknown> }) => <p style={{ ...p.style, zIndex: 7 }}>x</p>;

/** A string from data as text, as an attribute's value, in a textarea. */
export const Text = (p: { s: string }) => (
  <section>
    <p title={p.s} data-x={p.s}>
      {p.s}
    </p>
    <textarea value={p.s} />
  </section>
);

/** The head: a title and a meta from data. */
export const Head = (p: { s: string; props: Record<string, unknown> }) => (
  <main>
    <title>{p.s}</title>
    <meta name="description" content={p.s} {...p.props} />
  </main>
);

/** A resource's value, sent to the browser in the page's data script. */
export const Data = (p: { s: string }) => {
  const v = resource(async () => p.s);
  return (
    <Suspense fallback={null}>
      <b>{() => v.value?.length}</b>
    </Suspense>
  );
};

/** URLs from data: a link's, a frame's, a form's; and one written in the JSX itself. */
export const Urls = (p: { url: string }) => (
  <nav>
    <a href={p.url}>a</a>
    <iframe src={p.url} />
    <form action={p.url}>
      <button formaction={p.url}>b</button>
    </form>
    <a title={p.url}>t</a>
    <a href="javascript:void 0">own</a>
  </nav>
);

/** Markup props from a spread (left out), and written in the JSX beside one (kept). */
export const Markup = (p: { props: Record<string, unknown>; html: string }) => (
  <section>
    <div {...p.props} />
    <iframe {...p.props} />
    <div {...p.props} innerHTML={p.html} />
    <iframe srcdoc={p.html} {...p.props} />
  </section>
);

/** A tag from data, through Dynamic. */
export const Tag = (p: { tag: string }) => <Dynamic component={p.tag}>x</Dynamic>;

/** A tag and its props from data, through Dynamic. */
export const DynamicSpread = (p: { tag: string; props: Record<string, unknown> }) => <Dynamic component={p.tag} {...p.props} />;

/** CSS from the app (a theme's, a selector with >) in a style element; and one that holds its own closing tag. */
export const Style = (p: { css: string }) => (
  <div>
    <style>{p.css}</style>
    <style>{"a>b{color:red}"}{p.css}</style>
  </div>
);

/** A URL from data where an SVG animation writes a link's href (`<set to>`, `<animate values>`), or an object loads it. */
export const Animated = (p: { url: string }) => (
  <svg>
    <a>
      <set attributeName="href" to={p.url} />
      <animate attributeName="href" values={"#a;" + p.url} from={p.url} by={p.url} />
      <animate attributeName="opacity" values="0;1" />
      <text>x</text>
    </a>
    <object data={p.url} />
  </svg>
);

/** A URL and markup from data under names in other cases, in the JSX and from a spread. */
export const Cased = (p: { url: string; html: string }) => (
  <div>
    {/* @ts-expect-error: fk's types know href alone; a plain JS app (or a cast) writes it */}
    <a HREF={p.url} />
    <a {...({ Href: p.url } as any)} />
    <iframe SRC={p.url} {...({ SRCDOC: p.html } as any)} />
    <iframe {...({ srcDoc: p.html } as any)} />
    {/* @ts-expect-error: as HREF */}
    <form ACTION={p.url}>
      {/* @ts-expect-error: as HREF */}
      <button FORMACTION={p.url} />
    </form>
    <svg>
      <set TO={p.url} />
      <animate VALUES={"0;" + p.url} />
    </svg>
  </div>
);

/** Data in a script's text (JSON-LD), and the page after it. */
export const Script = (p: { data: unknown }) => (
  <div>
    <script type="application/ld+json">{JSON.stringify(p.data)}</script>
    <p id="after">after</p>
  </div>
);

/** A URL that is not a string (an array from JSON, a URL object), in an attribute and in the head (#254). */
export const NotStrings = (p: { url: unknown }) => (
  <nav>
    <link rel="canonical" href={p.url as string} />
    <a href={p.url as string}>a</a>
    <iframe src={p.url as string} />
    <a {...({ href: p.url } as {})}>s</a>
  </nav>
);

/** Spread data whose __proto__ (kept as an own key by JSON.parse) holds markup (#255). */
export const ProtoSpread = (p: { data: Record<string, unknown> }) => <div {...p.data} />;

/** Whether Keys' live spread and live style give their objects. */
export const shown = signal(true);
type FromData = Record<string, string>;
/** Objects from data in each place that takes one: a key may be no attribute's name, or no CSS property's. */
export const Keys = (p: { attrs: FromData; css: FromData }) => (
  <main>
    <meta name="keys" {...p.attrs} />
    <link rel="keys" {...p.attrs} />
    <p {...p.attrs}>spread</p>
    <p {...(shown.value ? p.attrs : {})}>live</p>
    <Dynamic component="p" {...p.attrs} />
    <svg {...p.attrs}>
      <title {...p.attrs}>svg</title>
    </svg>
    <p style={p.css}>style</p>
    <p style={{ ...p.css }}>its own</p>
    <p {...{ style: p.css }}>in a spread</p>
    <p style={() => (shown.value ? p.css : {})}>live</p>
  </main>
);
