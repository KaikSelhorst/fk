import { container, fire } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { effect, ErrorBoundary, memo, onCleanup, onMount, render, signal } from "fk";

const html = (root: HTMLElement) => root.innerHTML.replace(/<!---->/g, "");

function Boom(props: { msg: string }): any {
  throw new Error(props.msg);
}

describe("ErrorBoundary", () => {
  test("a child that throws while being created: the fallback shows", () => {
    const root = container();
    render(
      <div>
        <ErrorBoundary fallback={<p>failed</p>}>
          <Boom msg="x" />
        </ErrorBoundary>
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><p>failed</p></div>");
  });

  test("the fallback gets the error and a reset that creates the children again", () => {
    const root = container();
    const broken = signal(true);
    let reset!: () => void;
    function Maybe(): any {
      if (broken.peek()) throw new Error("no");
      return <span>ok</span>;
    }
    render(
      <ErrorBoundary
        fallback={(err: unknown, r: () => void) => {
          reset = r;
          return <p>{(err as Error).message}</p>;
        }}
      >
        <Maybe />
      </ErrorBoundary>,
      root,
    );
    expect(html(root)).toBe("<p>no</p>");
    broken.value = false;
    reset();
    expect(html(root)).toBe("<span>ok</span>");
  });

  test("an error in a later update: children disposed, fallback shown", () => {
    const root = container();
    const n = signal(1);
    let cleaned = 0;
    function Child() {
      onCleanup(() => cleaned++);
      const m = memo(() => {
        if (n.value > 2) throw new Error("too big");
        return n.value;
      });
      return <b>{m}</b>;
    }
    render(
      <ErrorBoundary fallback={(e: unknown) => <i>{(e as Error).message}</i>}>
        <Child />
      </ErrorBoundary>,
      root,
    );
    expect(html(root)).toBe("<b>1</b>");
    n.value = 2;
    expect(html(root)).toBe("<b>2</b>");
    n.value = 3; // does not throw out of the write
    expect(html(root)).toBe("<i>too big</i>");
    expect(cleaned).toBe(1);
    n.value = 4; // the child is gone: nothing runs
    expect(html(root)).toBe("<i>too big</i>");
  });

  test("an error in a user effect inside the boundary", () => {
    const root = container();
    const n = signal(0);
    function Child() {
      effect(() => {
        if (n.value === 1) throw new Error("effect");
      });
      return <b>child</b>;
    }
    render(
      <ErrorBoundary fallback={<p>caught</p>}>
        <Child />
      </ErrorBoundary>,
      root,
    );
    expect(html(root)).toBe("<b>child</b>");
    n.value = 1;
    expect(html(root)).toBe("<p>caught</p>");
  });

  test("an error in onMount inside the boundary: the fallback shows, as for an effect's", async () => {
    const Mounted = () => {
      onMount(() => {
        throw new Error("measured nothing");
      });
      return <p>content</p>;
    };
    const root = container();
    render(
      <ErrorBoundary fallback={(e: Error) => <p>failed: {e.message}</p>}>
        <Mounted />
      </ErrorBoundary>,
      root,
    );
    await Promise.resolve();
    expect(html(root)).toBe("<p>failed: measured nothing</p>");
  });

  test("a branch that appears later and throws", () => {
    const root = container();
    const on = signal(false);
    render(
      <section>
        <ErrorBoundary fallback={<p>caught</p>}>
          {() => (on.value ? <>
            <Boom msg="late" />
          </> : null)}
        </ErrorBoundary>
      </section>,
      root,
    );
    expect(html(root)).toBe("<section></section>");
    on.value = true;
    expect(html(root)).toBe("<section><p>caught</p></section>");
  });

  test("siblings outside the boundary keep working; nested boundaries catch first", () => {
    const root = container();
    const n = signal(0);
    function Fails() {
      const m = memo(() => {
        if (n.value === 1) throw new Error("inner");
        return n.value;
      });
      return <b>{m}</b>;
    }
    render(
      <div>
        <ErrorBoundary fallback={<p>outer</p>}>
          <ErrorBoundary fallback={<p>inner</p>}>
            <Fails />
          </ErrorBoundary>
          <i>{n}</i>
        </ErrorBoundary>
        <u>{n}</u>
      </div>,
      root,
    );
    n.value = 1;
    expect(html(root)).toBe("<div><p>inner</p><i>1</i><u>1</u></div>");
  });

  test("an error of the fallback goes to the boundary around", () => {
    const root = container();
    render(
      <ErrorBoundary fallback={<p>outer</p>}>
        <ErrorBoundary fallback={(e: unknown): any => { throw e; }}>
          <Boom msg="x" />
        </ErrorBoundary>
      </ErrorBoundary>,
      root,
    );
    expect(html(root)).toBe("<p>outer</p>");
  });

  test("without a boundary, an update error still reaches the writer", () => {
    const root = container();
    const n = signal(0);
    const m = memo(() => {
      if (n.value === 1) throw new Error("loose");
      return n.value;
    });
    render(<b>{m}</b>, root);
    expect(() => (n.value = 1)).toThrow("loose");
  });

  test("event handler errors are not caught", () => {
    const root = container();
    render(
      <ErrorBoundary fallback={<p>caught</p>}>
        <button onClick={() => { throw new Error("click"); }}>b</button>
      </ErrorBoundary>,
      root,
    );
    expect(() => fire(root.firstElementChild!, "click")).toThrow("click");
    expect(html(root)).toBe("<button>b</button>");
  });
});
