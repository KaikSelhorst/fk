// /docs/forms: the Forms and validation guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Forms in fk: a server function takes a form with or without JavaScript, a schema validates it, and the page shows the result.";

export default () => <GuidePage slug="forms" description={description} Page={Forms} />;

const Forms = () => (
  <>
    <h1>Forms and validation</h1>
    <p>
      A <a href="/docs/server-functions">server function</a> receives a form the same way with or without JavaScript, from a native{" "}
      <code>{"<form>"}</code>, an <code>onSubmit</code> or any form library. A schema checks what it takes, and the page shows what it gave.
    </p>
    <h2>Its input, checked: a schema</h2>
    <p>
      Each server function is a public endpoint: anything can arrive. Give it a schema first, <code>server(schema, fn)</code>, and its
      argument is checked before the function runs. The function gets the schema's output (coerced, with defaults), typed by it. A call
      that does not match gets <code>{"{ error: { issues }, status: 422 }"}</code>, each issue with its message and its path, and the
      function is not called. Zod, Valibot, ArkType or any library that implements{" "}
      <a href="https://standardschema.dev" rel="external">
        Standard Schema
      </a>
      : fk adds no package.
    </p>
    <Code title="lib/auth.ts">{`
      import { cookies, error, redirect, server } from "fk/routes";
      import { z } from "zod";

      const SignIn = z.object({ email: z.email("Invalid e-mail"), password: z.string().min(8, "8 characters or more") });

      export const signIn = server(SignIn, async ({ email, password }) => {
        const r = await auth.signIn(email, password);
        if (r === "busy") return error({ tag: "BUSY" }, 503, { headers: { "retry-after": "5" } });
        if (r === null) return error({ tag: "WRONG" }, 401);
        cookies().set("session", r.session);
        return redirect("/");
      });
    `}</Code>
    <Code title="any form library's onSubmit (TanStack Form, React Hook Form, your own)">{`
      const { error } = await signIn(values);        // the form's values, an object
      if (error?.tag === "BUSY") busy.start();       // typed: "BUSY" | "WRONG", or the schema's issues
      else if (error?.tag === "WRONG") form.setError("password", "Wrong e-mail or password");
      else if (error && "issues" in error) for (const i of error.issues) form.setError(i.path.join("."), i.message);
    `}</Code>
    <ul class="points">
      <li>
        <b>The schema is the function's,</b> not a form's: what it takes (a DTO). A form library keeps its own state and its own schema for
        the fields, if it has one; fk owns no form state.
      </li>
      <li>
        <b>The same function for a form posted without JavaScript</b> (below): its fields become the schema's object first.
      </li>
      <li>
        <b>Its types cost nothing more</b> than the library's own: tsc over 500 functions takes the same time with the input inferred as
        written by hand in Zod and Valibot (ArkType's types +17%).
      </li>
    </ul>
    <h2>Forms, with or without JavaScript</h2>
    <p>
      <code>signIn.url</code> is where a function is called: a form's action. The browser posts the form itself, before the page is
      hydrated or with JavaScript off. After it, the browser shows the page again (a <code>303</code> to the page it came from, so its{" "}
      <code>load</code> runs again), or goes to the <code>redirect()</code> the function gave.
    </p>
    <Code title="routes/signup.tsx">{`
      const SignUp = z.object({
        name: z.string().min(2, "Too short"),
        age: z.coerce.number().int().min(18, "18 or more"),       // a form's fields are text: coerced
        address: z.object({ city: z.string() }),
        tags: z.array(z.string()).default([]),
        terms: z.stringbool().default(false),                     // a checkbox: "on", or absent
      });
      export const signUp = server(SignUp, async (input) => db.signUp(input));

      export default () => (
        <form method="post" action={signUp.url}>
          <input name="name" />
          <input name="age" type="number" />
          <input name="address.city" />                            {/* nested: { address: { city } } */}
          <input type="checkbox" name="tags[]" value="news" />     {/* a list, even of one */}
          <input type="checkbox" name="terms" />
          <button>Sign up</button>
        </form>
      );
    `}</Code>
    <p>A form's fields become the schema's object by four rules, the same with or without JavaScript:</p>
    <ul class="points">
      <li>
        <b>A name with dots is nested:</b> <code>address.city</code>; a number is an index: <code>items.0.name</code>. Indexes are the
        items' order: rows removed in the page (<code>items.3</code> and <code>items.7</code> left) are <code>[0]</code> and{" "}
        <code>[1]</code>, no holes. After a list, only an index: <code>items.length</code> is the request's error (400).
      </li>
      <li>
        <b>A name sent twice, or ending in <code>[]</code>, is a list:</b> <code>tags[]</code> with one box checked is{" "}
        <code>["news"]</code>, not <code>"news"</code>.
      </li>
      <li>
        <b>An empty field is absent:</b> a required one says so, an optional one passes; an empty number field is not <code>0</code> (
        <code>z.coerce.number()</code> of <code>""</code> would be).
      </li>
      <li>
        <b>The rest as the browser sent it:</b> text and files; converting them is the schema's (<code>z.coerce</code>,{" "}
        <code>v.toNumber()</code>, <code>string.numeric.parse</code>). Checked with Zod, Valibot and ArkType.
      </li>
    </ul>
    <p>
      Without a schema, a function that takes a <code>FormData</code> gets the form as it came: <code>{"server(async (form: FormData) => …)"}</code>.
      To stay on the page, call the function from the form's submit, with the form's values or a <code>FormData</code>:{" "}
      <code>{"onSubmit={(e) => { e.preventDefault(); signUp(new FormData(e.currentTarget)); }}"}</code>. Without JavaScript the same form
      still posts.
    </p>
    <h2>Its result on the page</h2>
    <p>
      <code>formResult(fn)</code> is what the function last gave this page, as a signal: what a call resolves (<code>{"{ data }"}</code>{" "}
      or <code>{"{ error, status }"}</code>, the schema's issues among them), or <code>undefined</code>. The same signal for a form the
      browser posted and a call from code on the page.
    </p>
    <Code title="routes/signup.tsx">{`
      import { error, formResult, redirect, server } from "fk/routes";

      const SignUp = z.object({ name: z.string().min(2, "Too short"), email: z.email("Invalid e-mail") });

      export const signUp = server(SignUp, async (input) => {
        if (await db.taken(input.email)) return error({ tag: "TAKEN", email: input.email }, 409);
        await db.signUp(input);
        return redirect("/welcome");
      });

      export default function SignUp() {
        const r = formResult(signUp);
        const error = () => r.value?.error;
        // the schema's message for a field (its 422), if any
        const issue = (field: string) => error()?.issues?.find((i) => i.path[0] === field)?.message;
        return (
          <form method="post" action={signUp.url}>
            <input name="name" />
            {issue("name") && <small>{issue("name")}</small>}
            <input name="email" />
            {issue("email") && <small>{issue("email")}</small>}
            {error()?.tag === "TAKEN" && <p>{error()!.email} has an account: sign in</p>}
            <button>Sign up</button>
          </form>
        );
      }
    `}</Code>
    <p>
      The browser keeps nothing of a form it posted. To show the values again after a post without JavaScript, the function sends back
      what it wants shown, in its own <code>error()</code>. Never a password: it would travel in a cookie.
    </p>
    <ul class="points">
      <li>
        <b>Posted without JavaScript,</b> the result goes back with the <code>303</code>, in a cookie only that page reads (
        <code>HttpOnly</code>, a minute at most). The page reads and deletes it when it renders, so a refresh or the back button shows the
        page without posting again. A function that returns nothing sets no cookie.
      </li>
      <li>
        <b>A cookie holds 4 kB</b>, a browser's limit (it drops a larger one without a word): an error and a few fields fit, a long text
        does not. One too large is an error that says so (the post gets 500), not a result lost. Called from JavaScript, nothing limits it.
      </li>
      <li>
        <b>Called from code on the page</b> (<code>onSubmit</code>), it is what that call gave: the same signal, the same page for both
        ways.
      </li>
      <li>
        <b>Nothing kept</b>: another visit of the page starts with none.
      </li>
    </ul>
    <h2>While it is on its way</h2>
    <p>
      <code>pending(fn)</code> says whether a call is on its way, as a signal. It is true from the call until its answer. A form whose
      action is the function's <code>url</code> counts too: from its submit until the next page shows.
    </p>
    <Code title="routes/news.tsx">{`
      import { pending, server } from "fk/routes";

      export const subscribe = server(async (form: FormData) => db.subscribe(String(form.get("email"))));

      export default function News() {
        const busy = pending(subscribe);
        return (
          <form method="post" action={subscribe.url}>
            <input name="email" />
            <button disabled={busy.value}>{busy.value ? "Subscribing…" : "Subscribe"}</button>
          </form>
        );
      }
    `}</Code>
    <ul class="points">
      <li>
        <b>Several calls at once</b>: true until the last one ends; another function's calls do not count. A failed network ends it too
        (the call rejects).
      </li>
      <li>
        <b>A form sent by code</b> (<code>preventDefault</code>, then the call) is counted once, by its call. The back button bringing the
        page back from the browser's cache finds it false. On the server it is false. 26 B gzip more on a page that calls a server
        function, for its call's start.
      </li>
    </ul>
  </>
);
