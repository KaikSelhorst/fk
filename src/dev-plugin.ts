// The fk plugin as fk dev runs it in Bun's dev server (bunfig's
// [serve.static] plugins): hot components on, and the app's routes/ folder
// (FK_ROUTES) for file-based routing.
import { fk } from "./plugin";

// with a server (FK_SSR_CHILD), a CSS file imported from code is not applied: warned about
export default fk({ hot: true, routes: process.env.FK_ROUTES || undefined, warnCss: process.env.FK_SSR_CHILD === "1" });
