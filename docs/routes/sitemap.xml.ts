// The docs' sitemap: every page, at the docs' domain.
import { sitemap } from "fk/routes";

export const GET = () => sitemap("https://fk.selhorst.dev");
