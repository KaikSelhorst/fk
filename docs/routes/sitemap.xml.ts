// The docs' sitemap: every page, under the base the site is built with (--base /fk/ on GitHub Pages).
import { sitemap } from "fk/routes";

export const GET = () => sitemap("https://kaikselhorst.github.io");
