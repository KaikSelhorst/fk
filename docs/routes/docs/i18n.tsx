// /docs/i18n: the Internationalization guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "Internationalization in fk: locales in the URL, typed messages loaded per page, hreflang, <html lang> and Intl for plurals, numbers and dates.";

export default () => <GuidePage slug="i18n" description={description} Page={I18n} />;

const I18n = () => (
  <>
    <h1>Internationalization</h1>
    <p>
      <code>routes/i18n.ts</code> names the app's languages, with <code>fk/i18n</code>'s <code>locales()</code>. Each has its messages, <code>messages/&lt;locale&gt;.ts</code> (<code>.tsx</code> with JSX in a message), and its pages
      under its prefix: <code>/pt/posts/x</code> is <code>routes/posts/[slug].tsx</code> in Portuguese, the default with none. Links,{" "}
      <code>href()</code>, <code>navigate()</code> and a load's <code>redirect()</code> keep a page's locale.
    </p>
    <Code title="routes/i18n.ts">{`
      import { locales } from "fk/i18n";

      export default locales({ default: "en", others: ["pt", "es"], timeZone: "America/Sao_Paulo", origin: "https://acme.com" });
    `}</Code>
    <Code title="messages/en.tsx">{`
      import { plural } from "fk/i18n";

      export const hello = (name: string) => \`Hello, \${name}\`;
      export const items = (n: number) => plural(n, { zero: "No items", one: "1 item", other: \`\${n} items\` });
      export const terms = (link: (text: string) => JSX.Element) => <>I agree to the {link("terms")}</>;
    `}</Code>
    <Code title="messages/pt.tsx">{`
      import { plural } from "fk/i18n";

      export const hello = (name: string) => \`Olá, \${name}\`;
      export const items = (n: number) => plural(n, { zero: "Nenhum item", one: \`\${n} item\`, other: \`\${n} itens\` });
      export const terms = (link: (text: string) => JSX.Element) => <>Aceito os {link("termos")}</>;
    `}</Code>
    <Code title="a component">{`
      import { href } from "fk/router";
      import { alternate, format, messages } from "fk/i18n";

      const t = messages(); // the page's locale's, typed by messages/en.ts
      <p>{t.hello(user.name)} · {t.items(cart.length)}</p>
      <p>{format.number(total, { style: "currency", currency: "BRL" })} · {format.date(post.date, { dateStyle: "long" })}</p>
      <a href={href("/posts/[slug]", { params: { slug } })}>…</a> // "/pt/posts/x" on a Portuguese page
      <a href={alternate("en")} hreflang="en">English</a>        // this page in English (a full load, its messages)
    `}</Code>
    <ul class="points">
      <li>
        <b>Messages are functions</b>, each an export of its own: a parameter typed, a plural through <code>plural()</code> (
        <code>Intl.PluralRules</code>: the forms each language has; a form is a category, not a number: 0 and 1.5 are{" "}
        <code>one</code> in Portuguese, so its <code>one</code> says <code>{"${n}"}</code>; <code>zero</code> is an exact 0 in
        every language), a link or bold inside a sentence as JSX. The default locale's file
        types every <code>messages()</code>. The build compares each other locale's file with it: a key missing, added or with other
        parameters stops the build, naming the key and the file. In <code>fk dev</code> it is a warning, for a translation under way.
      </li>
      <li>
        <b>
          <code>format.number</code> and <code>format.date</code>
        </b>{" "}
        are <code>Intl</code>'s, in the page's locale, each formatter made once. Dates use the app's <code>timeZone</code>, so the server
        and the browser write the same text; in each one's own time zone, hydration would show a mismatch.
      </li>
      <li>
        <b>The reader's language.</b> The root (<code>/</code>) sends them to theirs: the one they chose last (a page in a locale is
        remembered, the <code>locale</code> cookie), or <code>Accept-Language</code>'s. The default's prefix (<code>/en/posts/x</code>)
        redirects to the page without it. Every page's head has its hreflang links, and <code>&lt;html lang&gt;</code> its locale.
        Give <code>origin: "https://acme.com"</code> to <code>locales()</code> and they are full URLs, as search engines ask; without it they
        go from the site's root (<code>/pt/posts/x</code>). fk never takes the host from the request, which a cache would keep for everyone.
      </li>
      <li>
        <b>Switching language</b> is a link to <code>alternate(locale)</code>. The router knows the app's locales, so a link to another
        locale's page loads it whole, with its messages. <code>hreflang</code> on the link is for search engines and screen readers; the link
        works without it. From another locale, the link to the home page in the default one is <code>/en/</code>: the server remembers the
        choice and sends the reader to <code>/</code> (a static build links to <code>/</code> itself). A path is the same in every locale (<code>/pt/posts/x</code>); a slug per locale is the app's data.
      </li>
      <li>
        <code>locale()</code> and <code>messages()</code> work in components, loads, endpoints, server functions and middleware: a call or
        a navigation's data is in its page's locale.
      </li>
      <li>
        <b>Each page gets its own messages</b>, in its locale only: the build follows a route's imports (its layouts, the app's
        components) and sends the messages it reads, with its code, announced in the page's head. A message no page reads reaches no
        browser; a page reading them by a computed key (<code>t[key]</code>) gets them all.
      </li>
      <li>
        <b>Static pages</b> (<code>prerender()</code>) are written once per locale: <code>/about</code> and <code>/pt/about</code>.
      </li>
      <li>
        <b>Variants</b> (<code>pt-BR</code>, <code>pt-PT</code>): set <code>fallback: {"{ \"pt-PT\": \"pt-BR\" }"}</code> in{" "}
        <code>routes/i18n.ts</code>, and <code>messages/pt-PT.ts</code> holds only what differs. The rest comes from the first locale in
        the chain that has it, both in the build's check and in each page's messages.
      </li>
      <li>
        <b>Typed</b>: <code>locale()</code> is one of the names in <code>routes/i18n.ts</code>, and <code>alternate("br")</code> a type
        error. A language written right to left (Arabic, Hebrew) gets <code>&lt;html dir="rtl"&gt;</code>.
      </li>
      <li>
        <b>Translators.</b> <code>fk messages export</code> writes <code>translations/&lt;locale&gt;.json</code>: each locale's messages
        as text (<code>"Olá, {"{name}"}"</code>, and "" for one not yet translated), the flat JSON that translation tools read.{" "}
        <code>fk messages import translations/pt.json</code> writes a translator's texts back into <code>messages/pt.ts</code>, with the
        default locale's parameters, and checks the locales as the build does. The file's name is a locale <code>routes/i18n.ts</code>{" "}
        names, not the default one (its messages are the source). A message with logic (a <code>plural()</code>, JSX) is listed, to edit
        in its file.
      </li>
      <li>
        <b>What it costs</b>, against the same page writing its texts and <code>Intl</code> by hand: <code>messages()</code> +174 B
        gzip, <code>plural()</code> +147 B, <code>format</code> +172 B. An app without <code>routes/i18n.ts</code> +15 B. Against the
        others (2 locales × 500 messages, a page showing 3): fk 466 B, Paraglide 4,284 B, next-intl 15,432 B.
      </li>
    </ul>
    <h2>A language switcher</h2>
    <Code title="components/Languages.tsx">{`
      import { alternate, locale, type Locale } from "fk/i18n";
      import i18n from "../routes/i18n";

      const all = [i18n.config.default, ...i18n.config.others] as Locale[];

      export const Languages = () => (
        <nav aria-label="Language">
          {all.map((l) => (
            <a href={alternate(l)} hreflang={l} aria-current={l === locale() ? "true" : undefined}>
              {new Intl.DisplayNames([l], { type: "language" }).of(l)}  {/* "English", "Português", "Español" */}
            </a>
          ))}
        </nav>
      );
      // on /pt/posts/x: links to /posts/x, /pt/posts/x (current) and /es/posts/x
    `}</Code>
    <h2>The locale in the data</h2>
    <p>
      <code>locale()</code> works where data is read: a load, a server function, an endpoint. A navigation's data request and a call from a
      page are in that page's locale.
    </p>
    <Code title="routes/posts/[slug].tsx">{`
      import { locale, messages } from "fk/i18n";

      export const load = async ({ params }: LoadArgs<"/posts/[slug]">) => {
        const post = await db.post(params.slug, locale());           // "pt" under /pt: the Portuguese version
        if (!post) return error({ message: messages().notFound() }, 404); // the error page's text, translated too
        return post;
      };

      export default (p: PageProps<typeof load>) => {
        const t = messages();
        return (
          <article>
            <h1>{p.data.title}</h1>
            <p>{t.terms((text) => <a href="/terms">{text}</a>)}</p> {/* "I agree to the terms", the link inside */}
          </article>
        );
      };
    `}</Code>
    <h2>Variants</h2>
    <Code title="routes/i18n.ts">{`
      export default locales({ default: "en", others: ["pt-BR", "pt-PT"], fallback: { "pt-PT": "pt-BR" } });
    `}</Code>
    <Code title="messages/pt-PT.ts">{`
      // only what differs from pt-BR: every other message comes from messages/pt-BR.ts
      export const cart = () => "Carrinho de compras";
      export const phone = () => "Telemóvel";
    `}</Code>
    <h2>For translators</h2>
    <Code title="terminal">{`
      $ fk messages export
        translations/en.json  42 messages
        translations/pt.json  42 messages, 3 to translate
        with logic, edited in messages/<locale>.ts: items, terms

      # translations/pt.json, as a translation tool reads it:
      # { "hello": "Olá, {name}", "cart": "", "phone": "" }

      $ fk messages import translations/pt.json
        messages/pt.ts: 42 messages written
    `}</Code>
  </>
);
