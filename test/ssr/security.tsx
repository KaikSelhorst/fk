// Untrusted values rendered on the server, for test/security.test.tsx.
import { Dynamic, For, resource, signal, Suspense } from "fk";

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

/** The same CSS, and a script's JSON, in an <svg> or a <math>, where the parser reads tags and entities in them. */
const Css = (p: { css: string }) => <style>{p.css}</style>;
const Row = (p: { css: string }) => <a href="#x"><Css css={p.css} /></a>;
const Group = (p: { css: string }) => <g><style>{p.css}</style><path d="M0 0" /></g>;
const Html = (p: { css: string }) => <foreignObject><div><style>{p.css}</style><Css css={p.css} /></div></foreignObject>;
export const Foreign: Record<string, (p: { css: string }) => any> = {
  svg: (p) => <svg viewBox="0 0 8 8"><style>{p.css}</style><rect class="badge" width="8" height="8" /></svg>,
  "several texts": (p) => <svg><style>{"a{}"}{p.css}</style></svg>,
  "a component": (p) => <svg><Css css={p.css} /></svg>,
  "a link's component": (p) => <svg><g><Row css={p.css} /></g></svg>,
  "a component of a group": (p) => <svg><Group css={p.css} /></svg>,
  "a spread": (p) => <svg><style {...{ children: p.css }} /></svg>,
  "a spread's textContent": (p) => <svg><style {...{ textContent: p.css }} /></svg>,
  "a condition": (p) => <svg>{p.css !== "" && <style>{p.css}</style>}</svg>,
  "a list": (p) => <svg><For each={[p.css]}>{(css) => <style>{css}</style>}</For></svg>,
  script: (p) => <svg><script type="application/json">{p.css}</script></svg>,
  // @ts-expect-error (fk has no type for MathML)
  math: (p) => <math><style>{p.css}</style><mi>x</mi></math>,
  // @ts-expect-error (fk has no type for MathML)
  "a component in a math": (p) => <math><mrow><Css css={p.css} /></mrow></math>,
  // @ts-expect-error (fk has no type for MathML)
  "a foreignObject in a math": (p) => <math><foreignObject><style>{p.css}</style></foreignObject></math>,
  "an svg in a foreignObject": (p) => <svg><foreignObject><div><svg><style>{p.css}</style></svg></div></foreignObject></svg>,
  Dynamic: (p) => <Dynamic component="svg"><Css css={p.css} /></Dynamic>,
  "Dynamic, in capitals": (p) => <Dynamic component="SVG"><Css css={p.css} /></Dynamic>,
  "Dynamic, a math": (p) => <Dynamic component="math"><Css css={p.css} /></Dynamic>,
};
/** HTML again: raw, as outside. */
export const Again: Record<string, (p: { css: string }) => any> = {
  "a foreignObject": (p) => <svg><foreignObject><div><style>{p.css}</style></div></foreignObject></svg>,
  "a component in a foreignObject": (p) => <svg><foreignObject><Css css={p.css} /></foreignObject></svg>,
  "a component of one": (p) => <svg><Html css={p.css} /></svg>,
  "after an svg": (p) => <div><svg><rect /></svg><style>{p.css}</style><Css css={p.css} /></div>,
};

const Theme = (p: { css: string }) => <style>{p.css}</style>;
const Json = (p: { css: string }) => <script type="application/json">{p.css}</script>;
/** A style and a script with a text from data in each element the browser reads as text, with all that is in it. */
export const InText = (p: { css: string }) => (
  <main>
    <noscript>
      <style>{p.css}</style>
    </noscript>
    <noscript>
      <Theme css={p.css} />
      <Json css={p.css} />
      <svg>
        <foreignObject>
          <Theme css={p.css} />
        </foreignObject>
      </svg>
    </noscript>
    <iframe title="none">
      <Theme css={p.css} />
    </iframe>
    <textarea>
      <Theme css={p.css} />
    </textarea>
    {["noembed", "noframes"].map((tag) => (
      <Dynamic component={tag}>
        <Theme css={p.css} />
        <Json css={p.css} />
      </Dynamic>
    ))}
  </main>
);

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
