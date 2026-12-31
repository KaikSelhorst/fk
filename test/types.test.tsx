// Type-level checks of the public API: `bun run typecheck` fails if they
// break. The runtime part only makes sure the file is valid.
import { expect, test } from "bun:test";
import { href, navigate, Route, Router, setSearch, url, match, navigating, params, search, type ParamsOf } from "fk/router";
import { Dynamic, For, hydrate, lazy, Match, memo, Portal, Switch, signal, type Children, type Component, type JSX, type Reactive, type ReadonlySignal } from "fk";
import type { Json } from "../src/api";
// the type only: loading fk/server would load the server layer into this process
declare const renderToString: typeof import("fk/server").renderToString;

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const is = <T extends true>() => {};

test("public types", () => {
  const user = signal<{ name: string } | null>(null);
  const list = signal(["a", "b"]);
  const n = memo(() => list.value.length);

  // a branch: a ternary or && narrows what it reads, as anywhere in TypeScript
  <p>{user.value ? (is<Equal<typeof user.value, { name: string }>>(), user.value.name) : "none"}</p>;
  <p>{user.value && user.value.name}</p>;

  // For and Index: `each` takes an array, a signal or a getter of one
  <For each={list}>{(x) => (is<Equal<typeof x, string>>(), x)}</For>;
  <For each={() => list.value}>{(x, i) => (is<Equal<typeof i, ReadonlySignal<number>>>(), x)}</For>;
  <For each={["x"]} by={(x) => x}>{(x) => (is<Equal<typeof x, ReadonlySignal<string>>>(), x.value)}</For>;
  <For each={list} by="index">{(x, i) => (is<Equal<typeof x, ReadonlySignal<string>>>(), is<Equal<typeof i, number>>(), x.value)}</For>;

  // Switch/Match: a keyed case gets the truthy value
  <Switch fallback="none">
    <Match when={user}>{(u) => (is<Equal<typeof u, { name: string }>>(), u.name)}</Match>
    <Match when={() => user.value}>{(u) => u.name}</Match>
    <Match when={n}>
      <p>static</p>
    </Match>
  </Switch>;

  // a parameter with an extension after it: its name only
  is<Equal<ParamsOf<"/docs/[...path].md">, { path: string }>>();
  is<Equal<ParamsOf<"/posts/[slug].json">, { slug: string }>>();

  // the head: Open Graph's <meta property>, and the document's <html lang>
  <meta property="og:title" content={() => user.value?.name} />;
  <html lang="en" />;
  // @ts-expect-error not an attribute of <meta>
  <meta propertee="og:title" />;

  // components' settings: their values typed, a misspelled one an error
  const on = signal(false);
  <div popover={on} data-popover="manual" />;
  <span tooltip={on} data-delay={200} />;
  <span tooltip={on} data-delay="200" />;
  <div data-activation="manual" aria-orientation="vertical" />;
  // (a wrong one is a build error too: checked here through the props' type, no JSX to compile)
  type Div = JSX.IntrinsicElements["div"];
  // @ts-expect-error "manual" only
  ({ popover: on, "data-popover": "manul" }) satisfies Div;
  // @ts-expect-error a number of ms
  ({ tooltip: on, "data-delay": "2s" }) satisfies JSX.IntrinsicElements["span"];
  // @ts-expect-error "manual" only
  ({ "data-activation": "auto" }) satisfies Div;
  // @ts-expect-error horizontal or vertical
  ({ "aria-orientation": "sideways" }) satisfies Div;

  // lazy keeps the component's type, from a module or a component
  const Card = (p: { title: string }) => <p>{p.title}</p>;
  const LazyCard = lazy(async () => ({ default: Card }));
  const LazyCard2 = lazy(async () => Card);
  is<Equal<Parameters<typeof LazyCard>[0], { title: string }>>();
  is<Equal<Parameters<typeof LazyCard2>[0], { title: string }>>();
  <LazyCard title="x" />;
  // @ts-expect-error a missing prop
  <LazyCard2 />;
  void LazyCard.preload();

  // Dynamic: a component, a tag name or a signal of either; Portal: an optional mount
  const view = signal<Component<{ title: string }> | null>(Card);
  <Dynamic component={Card} title="x" />;
  <Dynamic component="button" type="button" />;
  <Dynamic component={view} title="x" />;
  <Portal mount={null as unknown as HTMLElement}>
    <p>modal</p>
  </Portal>;

  // attributes take values, signals and getters
  <p class={{ on: signal(true) }} style={{ color: signal("red") }} />;

  const r: Reactive<number> = n;
  expect(r).toBe(n);
});

test("router types", () => {
  const Page = (p: { children?: any }) => <main>{p.children}</main>;
  <Router base="/app">
    <Route path="/" component={Page}>
      <Route path="[id]" component={() => null} />
    </Route>
  </Router>;
  // a link is an <a>: a key with parameters goes through href()
  <a href="/x" title="t" target="_self">
    x
  </a>;
  <a href={href("/users/[id]", { params: { id: "1" } })}>user</a>;
  // a form's action takes a server function, its URL written; another attribute does not
  const save = Object.assign(async (_: FormData) => 1, { url: "/__fk/fn/x" });
  <form method="post" action={save}>
    <button formaction={save} />
    {/* @ts-expect-error a server function is no value */}
    <button title={save} />
  </form>;
  // checked, not run (this file has no DOM)
  const typesOnly = () => {
    // @ts-expect-error an unknown option
    navigate("/x", { push: true });
    navigate("/x", { replace: true, state: { a: 1 }, scroll: false });
    const id: string | undefined = params().value.id;
    const qs: string = url().value.search;
    const m: Record<string, string> | null = match("/users/[id]").value;
    const typed: { id: string; rest: string } = params<"/users/[id]/[...rest]">().value;
    // @ts-expect-error not a parameter of the pattern
    params<"/users/[id]">().value.name;
    const all: string = params<"/files/[...path]">().value.path;
    const t: { slug: string } | null = match("/posts/[slug]").value;
    const tab: string | undefined = search<"tab">().value.tab;
    // @ts-expect-error not one of the keys
    search<"tab">().value.q;
    setSearch({ tab: 2, q: null, open: true }, { replace: true });
    const busy: boolean = navigating().value;
    return [id, search, m, typed, all, t, tab, busy];
  };
  expect(typesOnly).toBeDefined();
});

test("server rendering types", () => {
  const App = () => <p>x</p>;
  // checked, not run
  const typesOnly = async () => {
    const html: string = await renderToString(() => <App />, { passes: 3 });
    // @ts-expect-error an unknown option
    await renderToString(() => <App />, { stream: true });
    const unmount: () => void = hydrate(() => <App />, document.body);
    return [html, unmount];
  };
  expect(typesOnly).toBeDefined();
});

test("attributes whose DOM property is a token list: sizes, sandbox, part (#268)", () => {
  const typesOnly = () => {
    <link rel="icon" sizes="32x32" href="/icon-32.png" />;
    <iframe sandbox="allow-scripts" />;
    <div part="label" />;
    // @ts-expect-error a token list's other names are no attributes
    <a relList="x" />;
  };
  expect(typesOnly).toBeDefined();
});

test("attributes that name another element by its id, microdata, and others with no string property in the DOM (#803)", () => {
  const typesOnly = () => {
    const id = signal<string | undefined>("profile");
    <button form="profile" />;
    <button form={id} popovertarget="more" commandfor="edit" command="show-modal" />;
    <input form={id.value} list="cities" popovertarget="more" />;
    <select form="profile" />;
    <textarea form="profile" />;
    <fieldset form="profile" />;
    <output form="profile" />;
    <object form="profile" />;
    <link rel="stylesheet" href="/a.css" blocking="render" />;
    <script src="/a.js" blocking="render" />;
    <style blocking="render" />;
    <article itemscope itemtype="https://schema.org/Recipe" itemid="urn:x" itemref="more">
      <h2 itemprop="name">Bread</h2>
    </article>;
    <meta charset="utf-8" />;
    // @ts-expect-error a <div> is in no form by its id
    <div form="profile" />;
    // @ts-expect-error nor a <label>, though the DOM has label.form
    <label form="profile" />;
    // @ts-expect-error nor an <option>
    <option form="profile" />;
    // @ts-expect-error a list of suggestions is an input's
    <button list="cities" />;
    // @ts-expect-error a link runs no command
    <a commandfor="edit" />;
    // @ts-expect-error the DOM's name: HTML writes popovertarget
    <button popoverTargetElement={null} />;
  };
  expect(typesOnly).toBeDefined();
});

test("event props: the event and its element", () => {
  const typesOnly = () => {
    // the element as currentTarget, delegated or not; the event by its name
    <input onInput={(e) => { const el: HTMLInputElement = e.currentTarget; is<Equal<typeof e.data, string | null>>(); return el.value; }} />;
    <button onClick={(e) => { const el: HTMLButtonElement = e.currentTarget; return [el.disabled, e.clientX]; }} />;
    <div onKeyDown={(e) => e.key} onPointerMove={(e) => e.pointerId} onDblClick={(e) => e.detail} />;
    <form onSubmit={(e) => (e.preventDefault(), e.submitter)} />;
    // events with no camel-case name, and a custom event's on:
    <div onFocus={(e) => { const el: HTMLDivElement = e.currentTarget; return [el.dataset, e.relatedTarget]; }} on:my-event={(e: Event) => e.type} />;
    // on: for an event onX spells is a build error (so not written as JSX here) and a type error: use onFocus
    // @ts-expect-error the type names it: "use onFocus"
    const _focus: JSX.IntrinsicElements["div"] = { "on:focus": () => {} };
    const _named: JSX.IntrinsicElements["div"]["on:focus"] = "use onFocus";
    // a handler written with the event's type keeps working
    <input onInput={(e: InputEvent) => e.data} onChange={(e: Event) => e.type} />;
    // a custom event: not typed, and not an error
    <div on:fk-something={(e) => e} />;
    // @ts-expect-error a DOM event's name misspelled
    <div onClik={() => {}} />;
    // @ts-expect-error a click is no keyboard event
    <button onClick={(e) => e.key} />;
    // @ts-expect-error a handler is a function
    <button onClick="alert(1)" />;
  };
  expect(typesOnly).toBeDefined();
});

// an app's own events, typed by adding to CustomEvents
declare module "fk" {
  interface CustomEvents {
    "cart-add": CustomEvent<{ id: string }>;
  }
}

test("attributes per tag, under HTML's names; JSX.Element; children; custom events", () => {
  const typesOnly = () => {
    const n = signal(1);
    // each tag's own attributes, HTML's lowercase names, live or not
    <input type="text" maxlength={n.value} readonly placeholder="name" value="x" autocomplete="off" />;
    <a href="/x" download target="_blank" rel="noopener">x</a>;
    <td colspan={2} tabindex="0" data-row={n.value} aria-label="cell" role="cell" />;
    <img src="/a.png" alt="" loading="lazy" width={10} />;
    <div innerHTML="<b>x</b>" hidden={false} title={() => (n.value > 0 ? "on" : null)} />;
    // @ts-expect-error a misspelled attribute
    <input placholder="name" />;
    // @ts-expect-error another tag's attribute: href is not an input's
    <input href="/x" />;
    // @ts-expect-error the DOM's camel-case name: HTML writes maxlength
    <input maxLength={3} />;
    // @ts-expect-error a value no attribute takes
    <input placeholder={{ a: 1 }} />;
    // SVG and custom elements keep any attribute
    <svg viewBox="0 0 10 10"><path d="M0 0" stroke-width={2} /></svg>;
    <my-widget some-prop="x" />;

    // a tag gives an element, not any
    const el = <p>x</p>;
    is<Equal<typeof el, JSX.Element>>();
    // @ts-expect-error JSX is no DOM node
    const node: HTMLElement = <p>x</p>;
    // children: what JSX can show
    const Box = (p: { children?: Children }) => <section>{p.children}</section>;
    <Box>text {1} {n} {() => n.value} {[<b />, "x"]} {null}</Box>;
    // @ts-expect-error an object is nothing JSX shows
    <section>{{ a: 1 }}</section>;

    // custom events: typed by CustomEvents, any other name an Event
    <div on:cart-add={(e) => { const id: string = e.detail.id; return id; }} on:other={(e) => e.type} />;
    return [node];
  };
  expect(typesOnly).toBeDefined();
});

/** A type that holds itself (a comment and its replies). */
interface Comment {
  text: string;
  at: Date;
  parent?: Comment;
  replies: Comment[];
}

test("Json: a value as JSON gives it back, what may be undefined possibly missing (#411)", () => {
  is<Equal<Json<{ a: string | undefined; b?: number }>, { a?: string; b?: number }>>();
  is<Equal<Json<{ a: { b: number | undefined }[] }>, { a: { b?: number }[] }>>();
  is<Equal<Json<(string | undefined)[]>, (string | null)[]>>();
  is<Equal<Json<{ d: Date; f: () => 1; n: null; u: unknown }>, { d: string; n: null; u: unknown }>>();
  is<Equal<Json<any>, any>>();
  is<Equal<Json<Record<string, number>>, Record<string, number>>>();
  const read = (c: Json<Comment>): (string | undefined)[] => [c.replies[0]?.replies[0]?.at, c.parent?.parent?.text];
  expect(read(JSON.parse(JSON.stringify({ text: "a", at: new Date(0), replies: [] })))).toEqual([undefined, undefined]);
});
