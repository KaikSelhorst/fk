// Switch and Match, in both modes (compiled by test/preload.ts, or FK_COMPILE=0).
import { container } from "./dom-shim";
import { describe, expect, test } from "bun:test";
import { For, Match, memo, onCleanup, render, Show, signal, Switch } from "fk";

const compiled = process.env.FK_COMPILE !== "0";
const html = (root: any) => root.innerHTML.replace(/<!---->/g, "");

describe("Switch", () => {
  test("the first truthy case wins; the fallback when none is", () => {
    const route = signal("home");
    const is = (r: string) => memo(() => route.value === r);
    const root = container();
    render(
      <Switch fallback={<p>404</p>}>
        <Match when={is("home")}>
          <h1>home</h1>
        </Match>
        <Match when={is("about")}>
          <h1>about</h1>
        </Match>
        <Match when={true}>
          <h1>always</h1>
        </Match>
      </Switch>,
      root,
    );
    expect(html(root)).toBe("<h1>home</h1>");
    route.value = "about";
    expect(html(root)).toBe("<h1>about</h1>");
    route.value = "x";
    expect(html(root)).toBe("<h1>always</h1>");
  });

  test("the fallback, and nothing without one", () => {
    const on = signal(false);
    const a = container();
    const b = container();
    render(
      <Switch fallback={<p>none</p>}>
        <Match when={on}>yes</Match>
      </Switch>,
      a,
    );
    render(
      <Switch>
        <Match when={on}>yes</Match>
      </Switch>,
      b,
    );
    expect(html(a)).toBe("<p>none</p>");
    expect(html(b)).toBe("");
    on.value = true;
    expect(html(a)).toBe("yes");
    expect(html(b)).toBe("yes");
  });

  test("a new winner disposes the old content; the same winner keeps it", () => {
    const n = signal(1);
    const log: string[] = [];
    const Part = (p: { name: string }) => {
      log.push(p.name);
      onCleanup(() => log.push("-" + p.name));
      return <b>{p.name}</b>;
    };
    const root = container();
    render(
      <Switch>
        <Match when={memo(() => n.value < 10)}>
          <Part name="small" />
        </Match>
        <Match when={memo(() => n.value >= 10)}>
          <Part name="big" />
        </Match>
      </Switch>,
      root,
    );
    n.value = 2;
    n.value = 3;
    expect(log).toEqual(["small"]);
    n.value = 20;
    expect(html(root)).toBe("<b>big</b>");
    n.value = 30;
    expect(log).toEqual(["small", "-small", "big"]);
  });

  test("conditions after the winner are not read", () => {
    const a = signal(true);
    const b = signal(false);
    let readsOfB = 0;
    const root = container();
    render(
      <Switch>
        <Match when={a}>a</Match>
        <Match
          when={() => {
            readsOfB++;
            return b.value;
          }}
        >
          b
        </Match>
      </Switch>,
      root,
    );
    b.value = true;
    b.value = false;
    expect(readsOfB).toBe(0);
    a.value = false;
    expect(readsOfB).toBe(1);
    expect(html(root)).toBe("");
    b.value = true;
    expect(html(root)).toBe("b");
  });

  test("a keyed case gets the value and is created again when it changes", () => {
    const user = signal<{ name: string } | null>(null);
    let created = 0;
    const root = container();
    render(
      <Switch fallback={<p>guest</p>}>
        <Match when={user}>
          {(u: { name: string }) => {
            created++;
            return <p>{u.name}</p>;
          }}
        </Match>
      </Switch>,
      root,
    );
    expect(html(root)).toBe("<p>guest</p>");
    user.value = { name: "ana" };
    expect(html(root)).toBe("<p>ana</p>");
    user.value = { name: "bia" };
    expect(html(root)).toBe("<p>bia</p>");
    expect(created).toBe(2);
    user.value = null;
    expect(html(root)).toBe("<p>guest</p>");
  });

  test("cases inside a fragment", () => {
    const k = signal(2);
    const root = container();
    render(
      <Switch>
        <Match when={memo(() => k.value === 1)}>one</Match>
        <>
          <Match when={memo(() => k.value === 2)}>two</Match>
          <Match when={memo(() => k.value === 3)}>three</Match>
        </>
      </Switch>,
      root,
    );
    expect(html(root)).toBe("two");
    k.value = 3;
    expect(html(root)).toBe("three");
  });

  test("a Switch per list row, and a Switch inside a case", () => {
    const items = signal([1, 2, 3, 4]);
    const big = signal(false);
    const root = container();
    render(
      <ul>
        <For each={items}>
          {(i: number) => (
            <Switch fallback={<li>odd {i}</li>}>
              <Match when={i % 2 === 0}>
                <Switch fallback={<li>even {i}</li>}>
                  <Match when={big}>
                    <li>EVEN {i}</li>
                  </Match>
                </Switch>
              </Match>
            </Switch>
          )}
        </For>
      </ul>,
      root,
    );
    expect(html(root)).toBe("<ul><li>odd 1</li><li>even 2</li><li>odd 3</li><li>even 4</li></ul>");
    big.value = true;
    expect(html(root)).toBe("<ul><li>odd 1</li><li>EVEN 2</li><li>odd 3</li><li>EVEN 4</li></ul>");
    items.value = [4, 1];
    expect(html(root)).toBe("<ul><li>EVEN 4</li><li>odd 1</li></ul>");
  });

  test.if(compiled)("live conditions and lazy children (compiled)", () => {
    const user = signal<{ name: string } | null>(null);
    const mode = signal("view");
    const root = container();
    render(
      <Switch fallback={<p>guest</p>}>
        <Match when={user.value && mode.value === "edit"}>
          <i>edit {user.value!.name}</i>
        </Match>
        <Match when={user.value}>
          <p>{user.value!.name}</p>
        </Match>
      </Switch>,
      root,
    );
    expect(html(root)).toBe("<p>guest</p>");
    user.value = { name: "ana" };
    expect(html(root)).toBe("<p>ana</p>");
    mode.value = "edit";
    expect(html(root)).toBe("<i>edit ana</i>");
  });

  test.if(compiled)("live props of every kind: when, fallback, children, each, by (compiled)", () => {
    const on = signal(false);
    const items = signal([{ id: 1, t: "a" }, { id: 2, t: "b" }]);
    const keys = { f: (r: { id: number }) => r.id };
    const label = signal("none");
    const root = container();
    render(
      <div>
        <Show when={on.value} fallback={<i>{label.value}</i>}>
          <For each={items.value} by={keys.f}>
            {(r) => <b>{r.value.t}</b>}
          </For>
        </Show>
        <Switch fallback={label.value}>
          <Match when={on.value}>{items.value.length}</Match>
        </Switch>
      </div>,
      root,
    );
    expect(html(root)).toBe("<div><i>none</i>none</div>");
    label.value = "off";
    expect(html(root)).toBe("<div><i>off</i>off</div>");
    on.value = true;
    expect(html(root)).toBe("<div><b>a</b><b>b</b>2</div>");
    items.value = [{ id: 3, t: "c" }];
    expect(html(root)).toBe("<div><b>c</b>1</div>");
  });
});
