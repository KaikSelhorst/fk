// /: the docs' first page (a static build writes a file that sends the reader there).
import { redirect } from "fk/routes";

export const load = () => redirect("/docs/introduction");

export default () => null;
