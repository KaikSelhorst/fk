// Dynamic, Portal and lazy, in both modes (compiled by test/preload.ts, or FK_COMPILE=0).
import { container, document, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import {
  createContext,
  Dynamic,
  ErrorBoundary,
  lazy,
  memo,
  onCleanup,
  Portal,
  render,
  resource,
  Show,
  signal,
  Suspense,
  useContext,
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
        <Show when={open}>
          <Portal>
            <p>modal</p>
          </Portal>
        </Show>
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
    const Theme = createContext("light");
    const n = signal(1);
    const Child = () => <b>{useContext(Theme)}</b>;
    const dispose = render(
      <Theme.Provider value="dark">
        <Portal mount={target}>
          <Child />
          {n}
        </Portal>
      </Theme.Provider>,
      root,
    );
    expect(html(target)).toBe("<span></span><b>dark</b>1");
    n.value = 2;
    expect(html(target)).toBe("<span></span><b>dark</b>2");
    dispose();
    expect(html(target)).toBe("<span></span>");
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
    <Show when={open}>
      <Portal mount={target}>
        <div class="modal">x</div>
      </Portal>
    </Show>,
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
          <Show when={one}>
            <C />
            <C />
          </Show>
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

  test("a failed load goes to the ErrorBoundary, and Suspense stops waiting", async () => {
    const root = container();
    const d = deferred<() => any>();
    const C = lazy(() => d.promise);
    render(
      <ErrorBoundary fallback={(e: any) => <p>{e.message}</p>}>
        <Suspense fallback={<p>loading</p>}>
          <C />
        </Suspense>
      </ErrorBoundary>,
      root,
    );
    expect(html(root)).toBe("<p>loading</p>");
    d.reject(new Error("offline"));
    await tick();
    expect(html(root)).toBe("<p>offline</p>");
    // a later use throws right away
    const again = container();
    render(
      <ErrorBoundary fallback={(e: any) => <p>{e.message}</p>}>
        <C />
      </ErrorBoundary>,
      again,
    );
    expect(html(again)).toBe("<p>offline</p>");
  });

  test("disposed while loading: Suspense stops waiting for it", async () => {
    const root = container();
    const d = deferred<() => any>();
    const C = lazy(() => d.promise);
    const show = signal(true);
    render(
      <Suspense fallback={<p>loading</p>}>
        <span>x</span>
        <Show when={show}>
          <C />
        </Show>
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
