// /docs: the first guide's, at its own address (one URL per page: left out of the sitemap).
import { redirect } from "fk/routes";

export const load = () => redirect("/docs/introduction");

export default () => null;
