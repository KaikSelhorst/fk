// /docs/control-flow: the Control flow guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Conditions, branches and switches in fk's JSX: a ternary or && creates only the branch that shows and keeps it while it shows.";

export default () => <GuidePage slug="control-flow" description={description} Page={ControlFlow} />;

const ControlFlow = () => (
  <>
    <h1>Control flow</h1>
    <p>
      A ternary or <code>&&</code> shows a branch. Only the branch that shows is created, and it is kept while the condition stays truthy
      (or falsy): a new <code>user.value</code> updates the name in place, it does not make the paragraph again. The same holds inside an
      arrow function (a row of <code>For</code> or <code>.map()</code>, a fallback, even a block that <code>return</code>s the branch), and for
      what a component returns: <code>{"const Gate = () => (session.value ? <App /> : <Login />)"}</code> follows the session. An early{" "}
      <code>{"if (session.value) return <App />"}</code> is not a branch: a component (or a row) runs once, so that <code>if</code> is
      decided once. The compiler warns about it, with the expression to write instead.
    </p>
    <Code>{`
      {user.value ? <p>Signed in as {user.value.name}</p> : <SignIn />}
      {cart.value.length > 0 && <Checkout />}
      <For each={users.value}>{(u) => (u.online.value ? <Online user={u} /> : <Offline />)}</For>

      // a component that returns a branch: live too
      const Gate = () => (session.value ? <App /> : <Login />);

      <Switch fallback={<NotFound />}>
        <Match when={tab.value === "posts"}><Posts /></Match>
        <Match when={tab.value === "about"}><About /></Match>
      </Switch>
    `}</Code>
    <h2>Several cases</h2>
    <p>
      <code>Switch</code> shows its first <code>Match</code> whose <code>when</code> is truthy, else its <code>fallback</code>. A{" "}
      <code>Match</code> whose children are a function gets that value, narrowed: no <code>!</code>, no second read.
    </p>
    <Code>{`
      <Switch fallback={<p>Signed out</p>}>
        <Match when={session.value?.admin}>{(admin) => <AdminBar since={admin.since} />}</Match>
        <Match when={session.value?.user}>{(user) => <p>Hello, {user.name}</p>}</Match>
      </Switch>
      // session.value = null: "Signed out"; a user: "Hello, Ada"; an admin: the bar
    `}</Code>
    <h2>Errors</h2>
    <p>
      An error thrown while rendering, or in an effect, goes to the nearest <code>ErrorBoundary</code>: it shows its fallback, and{" "}
      <code>reset</code> renders the children again.
    </p>
    <Code>{`
      <ErrorBoundary fallback={(error, reset) => <button onClick={reset}>Retry: {error.message}</button>}>
        <Chart />
      </ErrorBoundary>
    `}</Code>
    <p>
      <code>reset</code> renders the children as they are now: fix what broke them first, or they fail again. Boundaries nest, and an
      error goes to the nearest one: a broken widget takes its own corner, not the page. One that a layout puts around its{" "}
      <code>children</code> needs no <code>reset</code> to leave a page that failed: the next page shows in place of the fallback.
    </p>
    <Code>{`
      <ErrorBoundary fallback={() => <p>The page could not be shown.</p>}>
        <Header />
        <ErrorBoundary fallback={(e, reset) => <button onClick={() => { points.value = []; reset(); }}>Chart failed: reset it</button>}>
          <Chart data={points.value} />     {/* its error stays here; the header keeps working */}
        </ErrorBoundary>
      </ErrorBoundary>
    `}</Code>
    <p>
      An error in an event handler is not rendering: it goes to the browser as any thrown error, past every boundary. Catch it where it
      happens, and show what you need with a signal.
    </p>
    <Code>{`
      const failed = signal("");
      <button onClick={async () => {
        try {
          await save();
        } catch (e) {
          failed.value = (e as Error).message;  // shown below; no boundary sees it
        }
      }}>Save</button>
      {failed.value && <p class="error">{failed.value}</p>}
    `}</Code>
    <h2>Chosen at runtime, rendered elsewhere</h2>
    <p>
      <code>Dynamic</code> renders a component, or a tag, chosen at runtime (a tag name only: <code>"h1"</code>, <code>"my-element"</code>;
      anything else is an error, on the server as in the browser, and so are <code>"script"</code>, <code>"base"</code>, <code>"meta"</code>, <code>"link"</code>, <code>"style"</code>,{" "}
      <code>"iframe"</code>, <code>"object"</code>, <code>"embed"</code> and the like: a tag from data never makes code run, loads another page or sends the page elsewhere); <code>Portal</code> renders its children into another node (the
      body by default), with the context of where it is written.
    </p>
    <Code>{`
      <Dynamic component={editing.value ? Editor : Viewer} post={post.value} />
      <Dynamic component={level.value === 1 ? "h1" : "h2"}>{title.value}</Dynamic>

      <Portal>                                {/* the body, by default */}
        <dialog open>…</dialog>
      </Portal>
      <Portal mount={document.getElementById("toasts")!}>
        <Toast />                             {/* reads the contexts around the Portal, not around #toasts */}
      </Portal>
      <Portal mount={popup.document.body}>    {/* a window opened with window.open(): its clicks run here */}
        <Player />
      </Portal>
    `}</Code>
    <h2 id="code-splitting">Code splitting</h2>
    <p>
      <code>lazy()</code> loads a component on first use, in a chunk of its own; a <code>Suspense</code> around shows its fallback meanwhile.{" "}
      <code>Chart.preload()</code> starts loading it early (on hover, say).
    </p>
    <Code>{`
      import { lazy, Suspense } from "fk";

      const Chart = lazy(() => import("./Chart"));

      <button onPointerEnter={() => Chart.preload()} onClick={() => (open.value = true)}>Show the chart</button>
      {open.value && (
        <Suspense fallback={<p>Loading the chart…</p>}>
          <Chart data={points.value} />       {/* loaded on hover: often no fallback at all */}
        </Suspense>
      )}
    `}</Code>
  </>
);
