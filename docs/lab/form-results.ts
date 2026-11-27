// The Lab's study of "A form's result, without JavaScript": /lab/form-results (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "form-results",
  title: "A form's result, without JavaScript",
  question: "A form posted to a server function without JavaScript (before hydration, or with it off): how does the page " +
    "show the function's error or result (an e-mail refused, \"subscribed!\"), with what was typed still in its " +
    "fields?",
  status: "built",
  chosen: "flash",
  criteria: [
    {
      key: "noJs",
      label: "Without JS",
      hint: "the error and the result show on the page, the fields kept, with JavaScript off",
    },
    { key: "refresh", label: "Refresh-safe", hint: "a refresh or the back button does not post the form again" },
  ],
  notes: [
    "Today: a success is a 303 back to the page it came from (its load runs again), a redirect() the function gave " +
      "is followed; an error() it returns is sent as it is, so without JavaScript the user sees its JSON on a blank " +
      "page. With JavaScript the caller gets the Response and shows what it wants.",
    "No framework keeps what was typed by itself without JavaScript: the function sends the values back with its " +
      "error, and the page puts them in the fields (`value=`).",
    "Whatever is chosen, the same reader serves the call from code: `formResult(fn)` gives the last result or " +
      "error of `fn` on this page, whether the form was posted by the browser or called from onSubmit, so a page " +
      "writes one code for both.",
    "Nothing is kept for later nor run again by itself (as for server functions): a result is shown once, on the " +
      "page that posted.",
    "Why nothing does better: for a refresh not to post again, the page in the history must come from a GET; " +
      "without JavaScript only a redirect turns a POST into one, so a second request is unavoidable. The result then " +
      "reaches that GET in the URL (public), in a store on the server (state, several instances) or in a cookie: the " +
      "cookie is the least.",
    "The limit is the browser's, not fk's: a cookie holds ~4 kB (RFC 6265's minimum, where browsers stop), and one " +
      "larger is dropped without a word. Split in several it meets the proxies' header limits (8 to 16 kB). Kept: a " +
      "result too large for the cookie is an error that says so, not a result gone; a long text (a textarea) is not " +
      "sent back.",
    "With JavaScript none of it: the call gets its answer as JSON, no cookie, no limit. The cookie is only the " +
      "fallback, before hydration or with JavaScript off.",
  ],
  frameworks: [
    {
      name: "SvelteKit",
      code: `// +page.server.ts
export const actions = {
  default: async ({ request }) => {
    const email = (await request.formData()).get("email");
    if (!email) return fail(422, { email, missing: true });
  },
};
// +page.svelte: the action's result, rendered in the POST's answer
<script>let { form } = $props();</script>
{#if form?.missing}<p>The e-mail is required</p>{/if}
<input name="email" value={form?.email ?? ""} />`,
      complaints: [
        "The answer to the POST is the page: a refresh asks to post again",
        "`form` is the last action's, untyped across several actions on a page",
        "use:enhance is needed to keep it without a reload",
      ],
    },
    {
      name: "React Router (Remix)",
      code: `export async function action({ request }) {
  const email = (await request.formData()).get("email");
  if (!email) return data({ error: "required" }, { status: 422 });
  return redirect("/thanks");
}
export default function Page() {
  const result = useActionData<typeof action>();
  return <Form method="post">{result?.error}<input name="email" /></Form>;
}`,
      complaints: [
        "A route's single action: several forms branch on a hidden field",
        "The page rendered in the POST's answer, the refresh prompt",
      ],
    },
    {
      name: "Next.js",
      code: `"use client";
const [state, formAction] = useActionState(subscribe, null);
<form action={formAction}>{state?.error}<input name="email" /></form>`,
      complaints: [
        "Without JavaScript only once React has the page's state (progressive only with useActionState and a permalink)",
        "A client component and a directive for a form",
        "The action's signature changes: (prevState, formData)",
      ],
    },
  ],
  options: [
    {
      id: "as-is",
      name: "As today: the error's JSON",
      summary: "Nothing more: without JavaScript an error() is shown as JSON; pages that need better call the function from " +
        "onSubmit.",
      code: `<form method="post" action={subscribe.url}
  onSubmit={async (e) => {
    e.preventDefault();
    const r = await subscribe(new FormData(e.currentTarget)).catch((r: Response) => r.json());
    message.value = r.message;
  }}>`,
      pros: ["Nothing to build", "Nothing in the browser's bundle"],
      cons: ["Without JavaScript an error is a blank page with JSON", "Each page writes its own result handling"],
      cost: "nothing",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 3, noJs: 1, refresh: 5 },
    },
    {
      id: "render",
      name: "The page rendered in the POST's answer",
      summary: "The server answers the form's POST with the page it came from (its Referer's route), rendered with the " +
        "function's result: 422 for an error, 200 for a result; `formResult(fn)` reads it (SvelteKit's form actions, " +
        "Remix's useActionData).",
      code: `const r = formResult(subscribe); // the POST's result, in the page it renders
<input name="email" value={r.value?.error?.email ?? ""} />
<Show when={r.value?.error}>{(e) => <p class="error">{e.message}</p>}</Show>`,
      pros: ["No round trip more", "The result goes through no store", "Familiar from SvelteKit and Remix"],
      cons: [
        "A refresh posts the form again (the browser asks), the back button too",
        "The server renders a page at the function's URL, found by the Referer (missing with Referrer-Policy: " +
          "no-referrer)",
        "The page's URL in the address bar is the function's",
      ],
      cost: "~0.1 kB gzip (formResult), the server's render path for a POST",
      scores: { dx: 4, performance: 5, size: 4, effort: 2, familiar: 5, noJs: 5, refresh: 2 },
    },
    {
      id: "flash",
      name: "Back to the page, the result in a cookie read once",
      summary: "The answer stays a 303 back to the page; the function's result or error goes with it in a short cookie (its " +
        "id, the JSON), which the page's render reads and deletes: `formResult(fn)`. Post/Redirect/Get, as for a " +
        "success today.",
      code: `const subscribe = server(async (form: FormData) => {
  const email = String(form.get("email"));
  if (!email.includes("@")) return error({ email, message: "Invalid e-mail" }, 422);
  await db.subscribe(email);
  return { ok: true };
});

const r = formResult(subscribe); // { data } or { error, status }, once
<input name="email" value={r.value?.error?.email ?? ""} />
<Show when={r.value?.error}>{(e) => <p class="error">{e.message}</p>}</Show>
<Show when={r.value?.data?.ok}><p>Subscribed!</p></Show>`,
      pros: [
        "A refresh or the back button posts nothing (the last request is a GET)",
        "The same flow as a success: always a 303, the URL the page's",
        "Built on cookies(): HttpOnly, SameSite=Lax, read and deleted on the next render",
        "A cookie only when there is something to show: a success that returns nothing stays a bare 303",
        "Its Path the page's and Max-Age=60: sent with no other request, gone by itself if never read",
        "Read and deleted before the render starts: works for a streamed page too",
        "Unsigned on purpose: another site cannot set it, and what it holds is shown only to the user who sent it, " +
          "escaped",
      ],
      cons: [
        "A cookie holds ~4 kB (the browser's limit): an error and a few fields, not a list; larger is an error " +
          "that says so",
        "One round trip more (the 303's GET), on the same connection",
        "Less known than rendering in the answer",
      ],
      cost: "~0.1 kB gzip (formResult), a cookie on a form's 303",
      scores: { dx: 4, performance: 4, size: 4, effort: 4, familiar: 3, noJs: 5, refresh: 5 },
      recommended: true,
    },
    {
      id: "query",
      name: "Back to the page, the result in the URL",
      summary: "The 303 back carries the result in the query string (`?fk-form=…`), which the page reads and the router " +
        "then removes.",
      code: `// /news?fk-form=lib%2Fforms.ts%23subscribe:%7B%22message%22…
const r = formResult(subscribe);`,
      pros: ["No cookie", "Refresh-safe after the router removes it"],
      cons: [
        "What was typed goes in the URL: history, logs, the Referer of the next page",
        "Without JavaScript nothing removes it: a refresh shows it again",
        "URLs have limits too",
      ],
      cost: "~0.1 kB gzip",
      scores: { dx: 3, performance: 4, size: 4, effort: 4, familiar: 2, noJs: 4, refresh: 3 },
    },
  ],
};
