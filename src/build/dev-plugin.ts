// The fk plugin as fk dev runs it in Bun's dev server (bunfig's
// [serve.static] plugins): hot components on, and the app's routes/ folder
// (FK_ROUTES) for file-based routing.
import { fk } from "./plugin";

// (FK_ROOT: the app's folder, for server functions' ids)
export default fk({ hot: true, routes: process.env.FK_ROUTES || undefined, root: process.env.FK_ROOT || undefined });
