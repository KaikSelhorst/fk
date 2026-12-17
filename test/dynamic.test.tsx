// Dynamic, Portal and lazy, in both modes (compiled by test/preload.ts, or FK_COMPILE=0).
import { container, document, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import {
  context,
  Dynamic,
  ErrorBoundary,
  For,
  lazy,
  memo,
  onCleanup,
  Portal,
  render,
  resource,
  signal,
  Suspense,
  type Component,
} from "fk";

const compiled = process.env.FK_COMPILE !== "0";
const html = (root: any) => root.innerHTML.replace(/<!---->/g, "");

/** A promise resolved by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe("Dynamic", () => {
  test("renders a component with the other props and its children", () => {
    const root = container();
    const Greet = (p: { name: string; children?: any }) => (
      <p>
        {p.name}: {p.children}
      </p>
    );
    render(
      <Dynamic component={Greet} name="ana">
        <b>hi</b>
      </Dynamic>,
      root,
    );
    expect(html(root)).toBe("<p>ana: <b>hi</b></p>");
  });

  test("a signal component switches, disposing the old one; the same one is kept", () => {
    const root = container();
    const log: string[] = [];
    const A = () => {
      log.push("A");
      onCleanup(() => log.push("-A"));
      return <i>a</i>;
    };
    const B = () => {
      log.push("B");
      onCleanup(() => log.push("-B"));
      return <u>b</u>;
    };
    const view = signal<Component<any>>(A);
    render(
      <div>
        <Dynamic component={view} />
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><i>a</i></div>");
    view.value = B;
    expect(html(root)).toBe("<div><u>b</u></div>");
    view.value = B;
    view.value = A;
    expect(html(root)).toBe("<div><i>a</i></div>");
    expect(log).toEqual(["A", "-A", "B", "-B", "A"]);
  });

  test("a tag name, with live props, events and children", () => {
    const root = container();
    const cls = signal("x");
    let clicks = 0;
    render(
      <Dynamic component="button" class={cls} onClick={() => clicks++}>
        go
      </Dynamic>,
      root,
    );
    expect(html(root)).toBe('<button class="x">go</button>');
    cls.value = "y";
    expect(html(root)).toBe('<button class="y">go</button>');
    fire(root.firstElementChild, "click");
    expect(clicks).toBe(1);
  });

  test("switches between a tag and a component, and to nothing", () => {
    const root = container();
    const Comp = () => <em>c</em>;
    const view = signal<any>("section");
    render(<Dynamic component={view}>s</Dynamic>, root);
    expect(html(root)).toBe("<section>s</section>");
    view.value = Comp;
    expect(html(root)).toBe("<em>c</em>");
    view.value = null;
    expect(html(root)).toBe("");
    view.value = "h1";
    expect(html(root)).toBe("<h1>s</h1>");
  });

  test("a tag inside an <svg> is an SVG element", () => {
    const root = container();
    render(
      <svg>
        <Dynamic component="circle" r="2" />
      </svg>,
      root,
    );
    const circle = (root.firstChild as any).firstElementChild;
    expect(circle.namespaceURI).toBe("http://www.w3.org/2000/svg");
    expect(html(root)).toBe('<svg><circle r="2"></circle></svg>');
  });

  test.if(compiled)("a live component expression switches (compiled)", () => {
    const root = container();
    const on = signal(true);
    const A = () => <i>a</i>;
    const B = () => <u>b</u>;
    render(<Dynamic component={on.value ? A : B} />, root);
    expect(html(root)).toBe("<i>a</i>");
    on.value = false;
    expect(html(root)).toBe("<u>b</u>");
  });

  test.if(compiled)("live props reach the component without re-creating it (compiled)", () => {
    const root = container();
    const n = signal(1);
    let created = 0;
    const Show2 = (p: { n: number }) => {
      created++;
      return <b>{p.n}</b>;
    };
    render(<Dynamic component={Show2} n={n.value} />, root);
    n.value = 2;
    expect(html(root)).toBe("<b>2</b>");
    expect(created).toBe(1);
  });
});

describe("Portal", () => {
  test("renders into document.body, and leaves it when disposed", () => {
    const root = container();
    const open = signal(true);
    const before = document.body.childNodes.length;
    render(
      <div>
        {() => (open.value ? <>
          <Portal>
            <p>modal</p>
          </Portal>
        </> : null)}
      </div>,
      root,
    );
    expect(html(root)).toBe("<div></div>");
    expect(html(document.body)).toContain("<p>modal</p>");
    open.value = false;
    expect(document.body.childNodes.length).toBe(before);
    open.value = true;
    expect(html(document.body)).toContain("<p>modal</p>");
    open.value = false;
    expect(document.body.childNodes.length).toBe(before);
  });

  test("into a given mount, after what it holds; reactive content and context work", () => {
    const root = container();
    const target = container();
    target.appendChild(document.createElement("span") as any);
    const Theme = context("light");
    const n = signal(1);
    const Child = () => <b>{Theme.value}</b>;
    const dispose = render(
      <Theme value="dark">
        <Portal mount={target}>
          <Child />
          {n}
        </Portal>
      </Theme>,
      root,
    );
    expect(html(target)).toBe("<span></span><b>dark</b>1");
    n.value = 2;
    expect(html(target)).toBe("<span></span><b>dark</b>2");
    dispose();
    expect(html(target)).toBe("<span></span>");
  });

  test("whose only child is a live region: what it shows when disposed leaves the mount, a new mount gets it (#188)", () => {
    const root = container();
    const t = container();
    const t2 = container();
    const on = signal(true);
    const mount = signal<Node>(t);
    const dispose = render(<Portal mount={mount}>{() => (on.value ? <i>i</i> : <b>b</b>)}</Portal>, root);
    expect(html(t)).toBe("<i>i</i>");
    on.value = false;
    expect(html(t)).toBe("<b>b</b>");
    mount.value = t2;
    expect([html(t), html(t2)]).toEqual(["", "<b>b</b>"]);
    dispose();
    expect(html(t2)).toBe("");
  });

  test("events of the portal's content are delegated", () => {
    const target = container();
    let clicks = 0;
    render(
      <Portal mount={target}>
        <button onClick={() => clicks++}>x</button>
      </Portal>,
      container(),
    );
    fire(target.firstElementChild, "click");
    expect(clicks).toBe(1);
  });
});

test("Portal: a single element goes in alone, without markers", () => {
  const target = container();
  const open = signal(true);
  render(
    <>{() => (open.value ? <>
      <Portal mount={target}>
        <div class="modal">x</div>
      </Portal>
    </> : null)}</>,
    container(),
  );
  expect(target.childNodes.length).toBe(1);
  expect(target.innerHTML).toBe('<div class="modal">x</div>');
  open.value = false;
  expect(target.childNodes.length).toBe(0);
});

describe("Portal, Suspense and a changing mount", () => {
  test("inside a waiting Suspense, the content waits too", async () => {
    const target = container();
    const d = deferred<string>();
    const root = container();
    function Data() {
      const r = resource(() => d.promise);
      return <b>{r}</b>;
    }
    render(
      <Suspense fallback={<p>loading</p>}>
        <Portal mount={target}>
          <div class="modal">
            <Data />
          </div>
        </Portal>
      </Suspense>,
      root,
    );
    expect(html(root)).toBe("<p>loading</p>");
    expect(html(target)).toBe("");
    d.resolve("ok");
    await tick();
    expect(html(target)).toBe('<div class="modal"><b>ok</b></div>');
  });

  test("a signal mount moves the same nodes; several nodes move together", () => {
    const a = container();
    const b = container();
    const where = signal<Node>(a);
    const n = signal(1);
    const dispose = render(
      <Portal mount={where}>
        <i>x</i>
        {n}
      </Portal>,
      container(),
    );
    const i = a.firstElementChild;
    expect(html(a)).toBe("<i>x</i>1");
    where.value = b;
    expect(html(a)).toBe("");
    expect(html(b)).toBe("<i>x</i>1");
    expect(b.firstElementChild).toBe(i);
    n.value = 2;
    expect(html(b)).toBe("<i>x</i>2");
    dispose();
    expect(html(b)).toBe("");
  });

  test.if(compiled)("a live mount prop moves a single element (compiled)", () => {
    const a = container();
    const b = container();
    const toB = signal(false);
    render(
      <Portal mount={toB.value ? b : a}>
        <p>m</p>
      </Portal>,
      container(),
    );
    expect(html(a)).toBe("<p>m</p>");
    toB.value = true;
    expect(html(a)).toBe("");
    expect(html(b)).toBe("<p>m</p>");
  });
});

describe("lazy", () => {
  test("instances in two boundaries: each waits until the load, and only for its own instances", async () => {
    const d = deferred<() => any>();
    const C = lazy(() => d.promise);
    const one = signal(true);
    const root = container();
    render(
      <div>
        <Suspense fallback="1…">
          {() => (one.value ? <>
            <C />
            <C />
          </> : null)}
          <b>a</b>
        </Suspense>
        <Suspense fallback="2…">
          <C />
        </Suspense>
      </div>,
      root,
    );
    expect(html(root)).toBe("<div>1…2…</div>");
    one.value = false;
    expect(html(root)).toBe("<div><b>a</b>2…</div>");
    one.value = true;
    expect(html(root)).toBe("<div>1…2…</div>");
    d.resolve(() => <i>c</i>);
    await tick();
    expect(html(root)).toBe("<div><i>c</i><i>c</i><b>a</b><i>c</i></div>");
    one.value = false;
    expect(html(root)).toBe("<div><b>a</b><i>c</i></div>");
  });

  test("shows Suspense's fallback while it loads, then the component", async () => {
    const root = container();
    const d = deferred<{ default: (p: { name: string }) => any }>();
    const Hello = lazy(() => d.promise);
    render(
      <Suspense fallback={<p>loading</p>}>
        <Hello name="ana" />
      </Suspense>,
      root,
    );
    expect(html(root)).toBe("<p>loading</p>");
    d.resolve({ default: (p) => <b>{p.name}</b> });
    await tick();
    expect(html(root)).toBe("<b>ana</b>");
  });

  test("without Suspense: nothing, then the component; once loaded it renders at once", async () => {
    const d = deferred<(p: { n: number }) => any>();
    let loads = 0;
    const Num = lazy(() => {
      loads++;
      return d.promise;
    });
    const root = container();
    render(<Num n={1} />, root);
    expect(html(root)).toBe("");
    d.resolve((p) => <i>{p.n}</i>);
    await tick();
    expect(html(root)).toBe("<i>1</i>");
    const again = container();
    render(<Num n={2} />, again);
    expect(html(again)).toBe("<i>2</i>");
    expect(loads).toBe(1);
  });

  test("live props reach the loaded component", async () => {
    const n = signal(1);
    const Num = lazy(async () => (p: { n: number }) => <i>{p.n}</i>);
    const root = container();
    render(<Num n={compiled ? n.value : (n as any)} />, root);
    await tick();
    expect(html(root)).toBe("<i>1</i>");
    n.value = 2;
    expect(html(root)).toBe("<i>2</i>");
  });

  test("preload starts the load once", async () => {
    let loads = 0;
    const C = lazy(async () => {
      loads++;
      return () => <b>c</b>;
    });
    const p1 = C.preload();
    const p2 = C.preload();
    expect(p1).toBe(p2);
    await p1;
    const root = container();
    render(<C />, root);
    expect(html(root)).toBe("<b>c</b>");
    expect(loads).toBe(1);
  });

  test("a failed load goes to the ErrorBoundary, and Suspense stops waiting; reset loads again", async () => {
    const root = container();
    const loads: ReturnType<typeof deferred<() => any>>[] = [];
    const C = lazy(() => (loads[loads.length] = deferred<() => any>()).promise);
    let reset!: () => void;
    render(
      <ErrorBoundary
        fallback={(e: any, r: () => void) => {
          reset = r;
          return <p>{e.message}</p>;
        }}
      >
        <Suspense fallback={<p>loading</p>}>
          <C />
        </Suspense>
      </ErrorBoundary>,
      root,
    );
    expect(html(root)).toBe("<p>loading</p>");
    loads[0]!.reject(new Error("offline"));
    await tick();
    expect(html(root)).toBe("<p>offline</p>");
    reset();
    expect(loads.length).toBe(2);
    expect(html(root)).toBe("<p>loading</p>");
    loads[1]!.resolve(() => <b>ok</b>);
    await tick();
    expect(html(root)).toBe("<b>ok</b>");
  });

  test("a loader that throws at once: the error goes to the boundary and the next use tries again", async () => {
    let fail = true;
    const C = lazy((): Promise<() => any> => {
      if (fail) throw new Error("sync");
      return Promise.resolve(() => <b>ok</b>);
    });
    const root = container();
    render(
      <ErrorBoundary fallback={(e: any) => <p>{e.message}</p>}>
        <Suspense fallback="…">
          <C />
        </Suspense>
      </ErrorBoundary>,
      root,
    );
    await tick();
    expect(html(root)).toBe("<p>sync</p>");
    fail = false;
    const again = container();
    render(
      <Suspense fallback="…">
        <C />
      </Suspense>,
      again,
    );
    await tick();
    expect(html(again)).toBe("<b>ok</b>");
  });

  test("list rows: one node each once it arrives; the rows move and leave with their content", async () => {
    const d = deferred<(p: { i: number }) => any>();
    const Row = lazy(() => d.promise);
    const ids = signal([1, 2, 3]);
    const root = container();
    render(
      <ul>
        <Suspense fallback={<p>loading</p>}>
          <For each={ids}>{(i: number) => <Row i={i} />}</For>
        </Suspense>
      </ul>,
      root,
    );
    d.resolve((p) => <li>{p.i}</li>);
    await tick();
    const ul = root.firstChild as any;
    expect(html(root)).toBe("<ul><li>1</li><li>2</li><li>3</li></ul>");
    // the Suspense's 4 markers and the list's end, and a node per row: no placeholder left
    expect(ul.childNodes.length).toBe(3 + 5);
    ids.value = [3, 1];
    expect(html(root)).toBe("<ul><li>3</li><li>1</li></ul>");
    ids.value = [2, 3, 1];
    expect(html(root)).toBe("<ul><li>2</li><li>3</li><li>1</li></ul>");
  });

  test("a component of many nodes, or of none, in place of its placeholder", async () => {
    const d = deferred<(p: { n: number }) => any>();
    const Many = lazy(() => d.promise);
    const show = signal(true);
    const root = container();
    render(
      <div>
        <Many n={2} />
        <Many n={0} />
        {() => (show.value ? <Many n={1} /> : null)}
        <b>end</b>
      </div>,
      root,
    );
    d.resolve((p) => (p.n === 0 ? null : <>{p.n === 2 ? <i>a</i> : null}<i>b</i>text</>));
    await tick();
    expect(html(root)).toBe("<div><i>a</i><i>b</i>text<i>b</i>text<b>end</b></div>");
    show.value = false;
    expect(html(root)).toBe("<div><i>a</i><i>b</i>text<b>end</b></div>");
  });

  test("a loaded component that throws while it renders goes to the ErrorBoundary", async () => {
    const d = deferred<() => any>();
    const Bad = lazy(() => d.promise);
    const root = container();
    render(
      <ErrorBoundary fallback={(e: Error) => <p>{e.message}</p>}>
        <Suspense fallback={<p>loading</p>}>
          <Bad />
        </Suspense>
      </ErrorBoundary>,
      root,
    );
    d.resolve(() => {
      throw new Error("broken");
    });
    await tick();
    expect(html(root)).toBe("<p>broken</p>");
  });

  test("with no ErrorBoundary, a failed load or a throwing instance stops neither the others nor Suspense", () => {
    // a process of its own: the error goes out as an unhandled rejection
    const r = Bun.spawnSync([process.execPath, "--preload", "./test/preload.ts", "test/fixtures/lazy-error.tsx"], {
      cwd: `${import.meta.dir}/..`,
      env: process.env,
    });
    expect(JSON.parse(r.stdout.toString())).toEqual(["load", "render", "<b>x</b>", "<b>1</b>"]);
  });

  test("disposed while loading: Suspense stops waiting for it", async () => {
    const root = container();
    const d = deferred<() => any>();
    const C = lazy(() => d.promise);
    const show = signal(true);
    render(
      <Suspense fallback={<p>loading</p>}>
        <span>x</span>
        {() => (show.value ? <>
          <C />
        </> : null)}
      </Suspense>,
      root,
    );
    expect(html(root)).toBe("<p>loading</p>");
    show.value = false;
    expect(html(root)).toBe("<span>x</span>");
    d.resolve(() => <b>c</b>);
    await tick();
    expect(html(root)).toBe("<span>x</span>");
  });

  test("a memo-driven Dynamic of lazy components", async () => {
    const A = lazy(async () => () => <i>a</i>);
    const B = lazy(async () => () => <u>b</u>);
    const which = signal("a");
    const view = memo(() => (which.value === "a" ? A : B));
    const root = container();
    render(
      <Suspense fallback="…">
        <Dynamic component={view} />
      </Suspense>,
      root,
    );
    await tick();
    expect(html(root)).toBe("<i>a</i>");
    which.value = "b";
    await tick();
    expect(html(root)).toBe("<u>b</u>");
  });
});

describe("new features: edge cases", () => {
  test("lazy: a module without a default export is a clear error", async () => {
    const C = lazy(async () => ({ Named: () => <b /> }) as any);
    const root = container();
    render(
      <ErrorBoundary fallback={(e: any) => <p>{e.message}</p>}>
        <Suspense fallback="…">
          <C />
        </Suspense>
      </ErrorBoundary>,
      root,
    );
    await tick();
    expect(html(root)).toContain("<p>fk: lazy() expected a component as the module's default export, and found no default export: add `export default` to the component");
  });

  test("a list of Dynamic rows: reversed, switched, shortened", () => {
    const A = (p: { i: number }) => <i>{p.i}</i>;
    const B = (p: { i: number }) => <b>{p.i}</b>;
    const view = signal<Component<{ i: number }>>(A);
    const items = signal([1, 2, 3, 4]);
    const root = container();
    render(
      <div>
        <For each={items}>{(i: number) => <Dynamic component={view} i={i} />}</For>
      </div>,
      root,
    );
    items.value = [4, 3, 2, 1];
    expect(html(root)).toBe("<div><i>4</i><i>3</i><i>2</i><i>1</i></div>");
    view.value = B;
    expect(html(root)).toBe("<div><b>4</b><b>3</b><b>2</b><b>1</b></div>");
    items.value = [3, 1, 4];
    expect(html(root)).toBe("<div><b>3</b><b>1</b><b>4</b></div>");
    items.value = [];
    expect(html(root)).toBe("<div></div>");
  });

  test("a list of branch rows: toggled, then moved and removed", () => {
    const on = signal(false);
    const items = signal([1, 2, 3]);
    const root = container();
    render(
      <ul>
        <For each={items}>
          {(i: number) => (
            () => (on.value ? <>
              <li>{i}</li>
            </> : <s>{i}</s>)
          )}
        </For>
      </ul>,
      root,
    );
    on.value = true;
    items.value = [3, 2, 1];
    expect(html(root)).toBe("<ul><li>3</li><li>2</li><li>1</li></ul>");
    on.value = false;
    items.value = [2];
    expect(html(root)).toBe("<ul><s>2</s></ul>");
  });

  test("Dynamic switches between SVG tags and keeps the namespace", () => {
    const tag = signal("circle");
    const root = container();
    render(
      <svg>
        <Dynamic component={tag} r="1" />
      </svg>,
      root,
    );
    tag.value = "rect";
    const el = (root.firstChild as any).firstElementChild;
    expect(el.nodeName.toLowerCase()).toBe("rect");
    expect(el.namespaceURI).toBe("http://www.w3.org/2000/svg");
  });

  test("Dynamic passes a ref to the element it creates", () => {
    let got: any = null;
    const root = container();
    render(<Dynamic component="input" ref={(el: any) => (got = el)} />, root);
    expect(got).toBe(root.firstElementChild);
  });

  test("a Portal in a list row leaves with its row", () => {
    const target = container();
    const items = signal([1, 2, 3]);
    render(
      <For each={items}>
        {(i: number) => (
          <Portal mount={target}>
            <p>{i}</p>
          </Portal>
        )}
      </For>,
      container(),
    );
    expect(html(target)).toBe("<p>1</p><p>2</p><p>3</p>");
    items.value = [1, 3];
    expect(html(target)).toBe("<p>1</p><p>3</p>");
  });

  test("a Portal held by a waiting Suspense goes to the latest mount", async () => {
    const a = container();
    const b = container();
    const where = signal<Node>(a);
    const d = deferred<string>();
    function Data() {
      const r = resource(() => d.promise);
      return <b>{r}</b>;
    }
    render(
      <Suspense fallback="…">
        <Portal mount={where}>
          <Data />
          <i>x</i>
        </Portal>
      </Suspense>,
      container(),
    );
    where.value = b;
    expect(html(a) + html(b)).toBe("");
    d.resolve("ok");
    await tick();
    expect(html(a)).toBe("");
    expect(html(b)).toBe("<b>ok</b><i>x</i>");
  });

  test("a Portal in an ErrorBoundary whose sibling throws later: its nodes go", () => {
    const target = container();
    const n = signal(0);
    const Bad = () => {
      const m = memo(() => {
        if (n.value > 0) throw new Error("x");
        return n.value;
      });
      return <b>{m}</b>;
    };
    const root = container();
    render(
      <ErrorBoundary fallback={<p>failed</p>}>
        <Portal mount={target}>
          <i>modal</i>
        </Portal>
        <Bad />
      </ErrorBoundary>,
      root,
    );
    expect(html(target)).toBe("<i>modal</i>");
    n.value = 1;
    expect(html(root)).toBe("<p>failed</p>");
    expect(html(target)).toBe("");
  });
});
