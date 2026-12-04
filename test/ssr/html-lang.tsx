// <html lang> written in a component, for test/ssr.test.tsx.
import { signal } from "fk";

export const lang = signal("en");

export const Page = () => (
  <main>
    <html lang={() => lang.value} />
    <title>Page</title>
    <h1>page</h1>
  </main>
);

export const WithChildren = () => (
  <html lang="en">
    <p>a document of its own</p>
  </html>
);
