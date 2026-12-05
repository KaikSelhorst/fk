// The Lab's study of "Internationalization": /lab/i18n (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "i18n",
  title: "Internationalization",
  question: "How does an app speak several languages: the locale in the URL, its messages, its dates and numbers, with only " +
    "what a page needs in the browser?",
  status: "built",
  chosen: "routes-messages",
  criteria: [
    { key: "bundle", label: "Bundle", hint: "the messages and code a page carries (higher: less)" },
    { key: "translators", label: "Translators", hint: "how a translator, not a developer, works on the messages" },
  ],
  notes: [
    "Today: nothing. An app can put its pages under `routes/[locale]/` and read `params().locale`, but every link " +
      "must add the locale, nothing detects the reader's language, nothing tells search engines the other versions " +
      "(hreflang), and the messages are the app's to load.",
    "The platform does the hard half, no package: `Intl` formats numbers and currencies (`NumberFormat`), dates " +
      "(`DateTimeFormat`), relative times, lists, a language's name (`DisplayNames`), and chooses a plural " +
      "(`PluralRules`: one, few, many, other, as each language has them). `Accept-Language` says what the reader " +
      "asked for; `<html lang>` and `dir` (right to left) what a page is in. fk takes no dependency (decided " +
      "2026-11-23).",
    "What only a framework can do: the locale in the URL with the file router (`/pt/posts/x` is " +
      "routes/posts/[slug].tsx, the locale read apart), links and `navigate()` keeping it (`href(\"/posts/[slug]\")` " +
      "gives `/pt/posts/x` on a Portuguese page), the root sending a reader to their language, hreflang links in " +
      "every page's head, static pages written once per locale (`prerender()`), and the messages a page needs, in " +
      "its locale only, sent with it.",
    "Messages as functions, not strings to parse: `hello: (name: string) => 'Olá, ' + name`, a plural through " +
      "`Intl.PluralRules`. Typed (a parameter missing is an error), no message format to parse in the browser (ICU's " +
      "parsers weigh kilobytes), and the compiler can tell which messages a page uses (`t.hello`, read statically). " +
      "A translator's tools speak JSON or ICU, not TypeScript: a file per locale they can open is the trade to weigh.",
    "A trap to avoid: a date formatted on the server with its time zone and again in the browser with the reader's " +
      "differs, and hydration then shows a mismatch. The locale's time zone set once (or the date formatted where it " +
      "is shown, in the browser) is part of the design.",
    "Reviewed for its DX before building: `satisfies Messages` by hand (forgotten, a translation missing passes) → " +
      "the build compares each locale's file with the default's and names what is missing; `plural(\"en\", n) === " +
      "\"one\" ? …` → `plural(n, { one, other })`; `new Intl.NumberFormat(locale(), …)` at each render (verbose, and " +
      "Intl's constructors are slow to make) and dates differing between the server's time zone and the browser's → " +
      "`format.number` / `format.date`, cached, in the app's time zone; no way to switch language → `href(url(), { " +
      "locale })`, the choice remembered; translators' tools → export and import, not a second format; and a " +
      "strength to keep: a message returning JSX for a link inside a sentence.",
    "Translated paths left out (decided 2026-11-24). A section's name per locale (`posts` → `artigos`) needs a " +
      "table checked against the routes, collisions found per locale, the table in the browser for links, and " +
      "redirects when a name changes; a content's slug per locale (`hello-world` → `ola-mundo`) is data: only the " +
      "page's load knows the other locales' (an `alternates` it would return for the language switcher and " +
      "hreflang). A distinct URL per locale (`/pt/…`) and hreflang are what search engines ask; the words of a path " +
      "weigh little, and large sites (MDN, GitHub's docs, Apple) keep theirs. An app storing a slug per locale " +
      "already gets `/pt/posts/ola-mundo` from `routes/posts/[slug].tsx`; only switching language on such a page " +
      "lands on the same slug in the other locale.",
    "Built (routes-messages), a first step. The server reads a request's locale before anything (`localize`): its " +
      "path's prefix, or, for a server function's call or form, its page's; the request the routes see without it, " +
      "so the manifest, middleware, loads and endpoints are unchanged. The router's base is the locale's prefix: " +
      "links, href() and navigate() keep it; a link with `hreflang` is left to the browser (a full load, the other " +
      "locale's messages). Measured: an app without routes/i18n.ts +14 B gzip (test/routes-app; first +169 B: the " +
      "base and the path's prefix worked out in FileRouter and preloadRoutes for every app, now passed by the " +
      "generated client when there are locales). Checked in Edge: /pt hydrated in Portuguese, a click updating a " +
      "plural (\"2 itens\"), a navigation keeping /pt with its data in Portuguese, the switcher a full load in " +
      "English. Not yet then: a page's messages only and prerender() per locale (done after, see below), " +
      "translators' export and import.",
    "Second step built: messages per page and prerender() per locale. Each message an export of its own (a bundler " +
      "drops exports nobody imports, never some of an object's properties). The CLI follows each route file's " +
      "imports within the app (Bun.Transpiler's scanImports, Bun.resolveSync) and keeps the messages whose names it " +
      "finds; a computed read (`t[key]`, `...t`) keeps them all. `.fk/messages/<locale>/<route>.ts` re-exports a " +
      "route's, and the browser imports them with the route's code (`withMessages`), its locale's only; the page's " +
      "head announces them with the route's scripts. Tested: a message no page reads is in no browser file. Static " +
      "pages and their data are keyed by the page's public path (`/pt/about`): before, a request for /pt/… was sent " +
      "the default locale's static file.",
    "Measured against the others (bench/i18n/size.ts): 2 locales × 500 messages, a page showing 3 in Portuguese, " +
      "the JavaScript it loads for its translations (gzip, minus the same page written by hand): fk 466 B, Paraglide " +
      "3 4,284 B, use-intl 4 (next-intl's core) 15,432 B. Then built: `dir=\"rtl\"` for a right-to-left language, " +
      "the locales typed (a name not in routes/i18n.ts a type error), and `fallback` (`{ \"pt-PT\": \"pt-BR\" }`: a " +
      "variant's file holds what differs, the build and each page's messages taking the rest from the chain).",
    "Then: a link to another locale's page is a full load with or without `hreflang` (the router told the app's " +
      "locales by configureLocales, in place of its hreflang check: +1 B for an app without i18n), and `fk messages " +
      "export` / `import` for translators (flat JSON, a message's `{name}` its parameter; one with logic listed, to " +
      "edit in its file).",
    "The experiment that decides: the same blog in two locales (a home, a post, a date, a plural, a link) with " +
      "each option and with Next (next-intl), Nuxt (@nuxtjs/i18n), SvelteKit (Paraglide) and Astro: lines and files " +
      "to set it up, the JavaScript and messages a page sends (one locale, three, thirty), what a missing " +
      "translation or a typo in a key does, and the time to render a page.",
  ],
  frameworks: [
    {
      name: "Next.js (next-intl)",
      code: `// a library; Next's App Router has no i18n of its own
// app/[locale]/layout.tsx, i18n/routing.ts (defineRouting), middleware.ts, i18n/request.ts
const t = useTranslations("Home");
<h1>{t("title")}</h1>`,
      complaints: [
        "No i18n in the App Router: a library, a `[locale]` folder around every page, a middleware, a request config",
        "Its server components opt the page into dynamic rendering unless each page sets the locale for static " +
          "rendering",
        "Keys as strings: a typo found at run time unless types are set up",
      ],
    },
    {
      name: "Nuxt (@nuxtjs/i18n)",
      code: `// a module (vue-i18n underneath), as its docs show
// nuxt.config: i18n: { locales: [...], strategy: "prefix_except_default", lazy: true }
const { t } = useI18n();
<h1>{{ t("home.title") }}</h1>`,
      complaints: [
        "vue-i18n's runtime and message compiler in the bundle; lazy loading of locale files to configure",
        "Messages as strings in JSON, keys untyped by default",
      ],
    },
    {
      name: "SvelteKit (Paraglide)",
      code: `// a compiler (Svelte's CLI sets it up): messages/*.json compiled to functions
import { m } from "$lib/paraglide/messages.js";
<h1>{m.home_title()}</h1>`,
      complaints: [
        "A compile step and a project file of its own (inlang)",
        "Each message function holds every locale's text: a page sends all locales of the messages it uses",
        "Its SvelteKit adapter deprecated in 2.0: setups changed across versions",
      ],
    },
    {
      name: "Astro",
      code: `// astro.config: i18n: { locales: ["en", "pt"], defaultLocale: "en", routing: { prefixDefaultLocale: false } }
import { getRelativeLocaleUrl } from "astro:i18n";
getRelativeLocaleUrl("pt", "posts/x"); // "/pt/posts/x"`,
      complaints: ["Routing only: the messages and their loading are the app's", "One folder per locale under src/pages"],
    },
  ],
  options: [
    {
      id: "routes-messages",
      name: "Locales in routes/, messages as typed functions, only what a page uses",
      summary: "`routes/i18n.ts` (optional, as routes/session.ts) names the locales, the default and the app's time zone; " +
        "the router reads the locale from the URL (`/pt/…`, the default with no prefix), `href`, links and " +
        "`navigate()` keep it, `alternate(locale)` is the same page in another (the choice remembered in a cookie, " +
        "over Accept-Language), the root sends a reader to their language, every page's head gets its hreflang " +
        "links, `prerender()` writes each locale. `messages/<locale>.ts` exports functions; the build checks each " +
        "against the default's (a key or a parameter missing: an error naming it, no `satisfies` to remember). " +
        "`messages()` gives the current locale's; the build follows a route's imports, sees which messages it reads " +
        "(`t.hello`) and sends those only, in its locale only. `plural(n, { one, other… })` picks a form with " +
        "`Intl.PluralRules`; `format.number`, `format.date` are `Intl` cached, in the app's time zone (the same text " +
        "on the server and in the browser: no hydration mismatch). A message can return JSX (a link inside a " +
        "sentence). `fk messages export` / `import` hand translators a flat JSON per locale.",
      code: `// routes/i18n.ts
import { locales } from "fk/i18n";
export default locales({ default: "en", others: ["pt", "es"], timeZone: "America/Sao_Paulo" });

// messages/en.ts: the default's, the others checked against it at the build
import { plural } from "fk/i18n";
export const hello = (name: string) => \`Hello, \${name}\`;
export const items = (n: number) => plural(n, { one: "1 item", other: \`\${n} items\` });
export const terms = (link: (text: string) => JSX.Element) => <>I agree to the {link("terms")}</>;

// messages/pt.ts: no \`satisfies\`; a key or a parameter missing is a build error
//   messages/pt.ts: fk expected \`items\` (in messages/en.ts) and found none
export const hello = (name: string) => \`Olá, \${name}\`;
export const items = (n: number) => plural(n, { one: "1 item", other: \`\${n} itens\` });
export const terms = (link: (text: string) => JSX.Element) => <>Aceito os {link("termos")}</>;

// any component, load or server function: typed, the locale from the URL
const t = messages();
<p>{t.hello(user.name)} · {t.items(cart.length)}</p>
<p>{format.number(total, { style: "currency", currency: "BRL" })} · {format.date(post.date, { dateStyle: "long" })}</p>
<a href={href("/posts/[slug]", { params: { slug } })}>…</a> // /pt/posts/x on a Portuguese page
<a href={alternate("en")} hreflang="en">English</a>        // this page in English, the choice remembered

// translators: a file per locale for their tools, and back
// fk messages export                    →  translations/pt.json
// fk messages import translations/pt.json`,
      pros: [
        "The URL, links, language switching, redirect, hreflang and static pages handled where the router already is",
        "A translation missing is a build error naming the key and the file: nothing to declare",
        "A page sends its messages, in its locale: not every message, not every locale",
        "Plurals for every language (Intl.PluralRules), numbers and dates cached and in one time zone (no " +
          "hydration mismatch)",
        "A sentence with a link or bold inside is a function returning JSX, typed (ICU and JSON make it markup in " +
          "a string)",
        "Translators keep their tools: export and import, the code stays the one way",
      ],
      cons: [
        "The compiler's work to find a page's messages (a dynamic `t[key]` sends all of them)",
        "A message with logic (a function beyond text and plurals) exports as a note, not as text to translate",
        "Translated paths not here, by choice (2026-11-24): /pt/posts/x, the same path in every locale (see the notes)",
        "A second reserved file in routes/",
      ],
      cost: "Estimate: the router's locale ~150–300 B gzip for an app with i18n.ts, plural and format ~100 B each when " +
        "used; each page's messages, its own; 0 B without",
      scores: { dx: 5, performance: 5, size: 5, effort: 1, familiar: 4, bundle: 5, translators: 4 },
      recommended: true,
    },
    {
      id: "routing-only",
      name: "The locale in the URL only (Astro's way)",
      summary: "`routes/i18n.ts` and everything the router does with a locale (the URL, links, redirect, hreflang, static " +
        "pages); the messages left to the app: plain objects, or any library.",
      code: `export default locales({ default: "en", others: ["pt"] });
// messages: the app's
const t = locale() === "pt" ? pt : en;`,
      pros: ["The part only a framework can do, and nothing more", "Any message tool: a translator's JSON, ICU"],
      cons: [
        "Each app loads its messages itself, usually all of them, every locale",
        "No types across locales unless the app writes them",
      ],
      cost: "Estimate: ~150–300 B gzip for the router's part; the messages the app's",
      scores: { dx: 3, performance: 4, size: 4, effort: 4, familiar: 4, bundle: 2, translators: 4 },
    },
    {
      id: "message-functions",
      name: "Every message a function holding every locale (Paraglide's way)",
      summary: "Messages compiled into one function each, `m.hello(name)`, its text for every locale inside, chosen by the " +
        "current one; only the messages a page imports are bundled.",
      code: `import { m } from "fk/messages"; // written from messages/*.json
<p>{m.hello({ name })}</p>`,
      pros: ["Only the messages used, by the bundler alone", "JSON for translators"],
      cons: [
        "Every locale's text of each message in every page: 30 locales, 30 texts each",
        "A generated module to keep in step",
      ],
      cost: "Estimate: per message used, every locale's text",
      scores: { dx: 4, performance: 5, size: 3, effort: 3, familiar: 3, bundle: 3, translators: 4 },
    },
    {
      id: "guide",
      name: "A guide only",
      summary: "`routes/[locale]/` as today, the locale passed to every link by hand, Intl for formats, messages the app's.",
      code: "<a href={`/${params().locale}/posts/${slug}`}>",
      pros: ["Nothing in fk"],
      cons: [
        "Every link written with its locale: one forgotten sends the reader to the default",
        "No detection, no hreflang, every locale's messages loaded",
      ],
      cost: "0",
      scores: { dx: 1, performance: 4, size: 5, effort: 5, familiar: 3, bundle: 2, translators: 3 },
    },
  ],
};
