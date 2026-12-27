// fk/i18n: an app's languages (routes/i18n.ts, messages/<locale>.ts) and their
// formats. src/routes/locales.ts holds it: the locale is the request's (on the
// server) or the router's (in the browser).
export { locales, locale, messages, alternate, plural, format, type Locale, type Locales, type LocalesConfig, type Messages } from "../routes";
