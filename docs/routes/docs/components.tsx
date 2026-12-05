// /docs/components: the Components guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "fk components are functions that run once, with props that stay live, even destructured, and children, refs and context.";

export default () => <GuidePage slug="components" description={description} Page={Components} />;

const Components = () => (
  <>
    <h1>Components</h1>
    <p>
      A component is a function of its props that runs once. Its props stay live: <code>{"{props.name}"}</code> follows whatever the parent
      passed, even destructured (<code>{"({ name }) =>"}</code> is rewritten by the compiler to read the prop).
    </p>
    <Code>{`
      const Greeting = (p: { name: string }) => <p>Hello, {p.name}!</p>;

      const name = signal("Ada");
      <Greeting name={name.value} />; // updates when name changes; Greeting does not run again
    `}</Code>
    <h2>Props</h2>
    <p>
      A default goes where the prop is destructured. It stays live: the default while the parent passes nothing, the parent's value once
      it does. <code>...rest</code> keeps the props not named, still live, to spread on an element or another component.
    </p>
    <Code title="Field.tsx">{`
      const Field = ({ label, size = "md", ...rest }: { label: string; size?: "sm" | "md"; name: string; placeholder?: string }) => (
        <label class={\`field \${size}\`}>
          {label}
          <input {...rest} />  {/* name and placeholder, live */}
        </label>
      );

      <Field label="E-mail" name="email" placeholder={hint.value} />;
    `}</Code>
    <p>
      <code>children</code> may be a function the component calls with what it has: a list that leaves each item's markup to its caller.
    </p>
    <Code>{`
      const Each = <T,>(p: { items: T[]; children: (item: T) => Children }) => <ul>{p.items.map((item) => <li>{p.children(item)}</li>)}</ul>;

      <Each items={users.value}>{(user) => <a href={\`/users/\${user.id}\`}>{user.name}</a>}</Each>;
    `}</Code>
    <h2>Context</h2>
    <p>
      A context passes a value down without props. <code>context(defaultValue)</code> makes one. As a component, it gives its{" "}
      <code>value</code> to what is inside. <code>.value</code> reads the nearest one around, or the default outside any. The value is live:
      pass a signal's value, and its readers follow it.
    </p>
    <Code>{`
      import { context, signal } from "fk";

      const Theme = context("light");
      const Button = () => <button class={Theme.value}>Save</button>;

      const theme = signal("dark");
      <>
        <Button />                       {/* "light": no provider around */}
        <Theme value={theme.value}>
          <Button />                     {/* "dark", then whatever theme becomes */}
          <Theme value="blue">
            <Button />                   {/* "blue": the nearest one */}
          </Theme>
        </Theme>
      </>;
    `}</Code>
    <h2>When it comes and goes</h2>
    <p>
      <code>onMount</code> runs once the component is in the page; it does not run on the server. <code>onCleanup</code> runs when the
      component leaves the page: a branch switched, a row removed, a page left. What the component started, it stops there.
    </p>
    <Code>{`
      import { onCleanup, onMount, signal } from "fk";

      const Clock = () => {
        const now = signal(new Date());
        const id = setInterval(() => (now.value = new Date()), 1000);
        onCleanup(() => clearInterval(id));            // shown again later: a new interval, the old one gone
        onMount(() => console.log("in the page"));
        return <time>{now.value.toLocaleTimeString()}</time>;
      };

      {open.value ? <Clock /> : null}                  // closed: its interval is cleared
    `}</Code>
    <h2>Events</h2>
    <p>
      Events are <code>onClick</code>, <code>onInput</code>, <code>onFocus</code>, and so on. A handler's event is typed by its name, with
      the element as <code>currentTarget</code>.
    </p>
    <Code>{`
      <input onInput={(e) => (query.value = e.currentTarget.value)} onFocus={() => (focused.value = true)} />
    `}</Code>
    <ul class="points">
      <li>
        <b>Events that bubble are delegated:</b> one listener per type, on the document. The others go on the element.
      </li>
      <li>
        <b>
          <code>on:</code>
        </b>{" "}
        is only for a custom event whose name <code>onX</code> cannot spell: <code>on:my-event</code> (typed in{" "}
        <a href="#types">Types</a>).
      </li>
      <li>
        <b>A listener that must run before the delegated ones</b> (to stop a click from reaching them, or on the capture phase) goes on the
        element itself, through <code>ref</code>:
      </li>
    </ul>
    <Code>{`
      const Menu = () => (
        <nav
          ref={(el) => {
            const outside = (e: PointerEvent) => !el.contains(e.target as Node) && (open.value = false);
            document.addEventListener("pointerdown", outside, { capture: true });
            onCleanup(() => document.removeEventListener("pointerdown", outside, { capture: true }));
          }}
        >
          …
        </nav>
      );
    `}</Code>
    <h2>class and style</h2>
    <p>
      <code>class</code> takes a string or an object of classes. <code>style</code> takes a string or an object of properties. In an
      object, each key is live on its own.
    </p>
    <Code>{`
      <input class={{ search: true, empty: query.value === "" }} style={{ color: color.value }} />
    `}</Code>
    <p>
      Attributes have HTML's names only: <code>class</code> and <code>for</code>, not <code>className</code> or <code>htmlFor</code>.
    </p>
    <h2>ref</h2>
    <p>
      <code>ref</code> gets the element when it is created. Use it with <code>onMount</code> for what needs the element in the page, such
      as focus.
    </p>
    <Code>{`
      import { onMount } from "fk";

      const Search = () => {
        let input!: HTMLInputElement;
        onMount(() => input.focus());
        return <input ref={(el) => (input = el)} />;
      };
    `}</Code>
    <h2 id="types">Types</h2>
    <p>
      Each tag takes its own attributes, typed from the DOM, under HTML's names. <code>{"<input maxlength={3} readonly />"}</code>{" "}
      type-checks; a misspelled attribute, or another tag's, does not.
    </p>
    <ul class="points">
      <li>
        <code>data-*</code> and <code>aria-*</code> go on any element.
      </li>
      <li>
        SVG elements and custom elements (<code>my-widget</code>) take any attribute.
      </li>
      <li>
        A tag gives a <code>JSX.Element</code>. A component types what it shows with <code>Children</code>.
      </li>
      <li>
        The events an app fires itself are typed with <code>CustomEvents</code>.
      </li>
    </ul>
    <Code>{`
      import type { Children } from "fk";

      const Card = (p: { title: string; children?: Children }) => (
        <section>
          <h2>{p.title}</h2>
          {p.children}
        </section>
      );

      declare module "fk" {
        interface CustomEvents {
          "cart-add": CustomEvent<{ id: string }>;
        }
      }

      <div on:cart-add={(e) => console.log(e.detail.id)} />;
    `}</Code>
    <h2>Outside JSX</h2>
    <p>
      For code that is handed a node, such as a dialog filled by other code or a third-party widget.{" "}
      <code>insert(parent, value, before?)</code> puts anything JSX can show into a node, live: nodes, text, signals, arrays, components.{" "}
      <code>resolve(value)</code> turns it into DOM nodes right away, as a <code>DocumentFragment</code>.
    </p>
    <Code>{`
      import { insert, resolve } from "fk";

      insert(document.getElementById("status")!, () => <b>{online.value ? "online" : "offline"}</b>); // live
      dialog.replaceChildren(resolve(<PlaceCard place={place} />));                                 // nodes, now
    `}</Code>
  </>
);
