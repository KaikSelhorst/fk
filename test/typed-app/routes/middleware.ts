// The root's middleware: every request gets an id.
import type { MiddlewareArgs } from "fk/routes";

let next = 0;
export default (_: MiddlewareArgs<"/middleware">) => ({ requestId: ++next });
