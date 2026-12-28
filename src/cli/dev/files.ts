// Which files fk dev takes as the app's.
import { dirname, resolve, sep } from "node:path";
import { CLI } from "../report";

export type AppFiles = ReturnType<typeof appFiles>;

/** Which files are the app's (`root`: its folder), and which fk's. */
export function appFiles(root: string) {
  // the app's modules: its own files, and any it imports from outside its
  // folder (a monorepo's shared code), but not packages nor fk itself
  const own = root + sep;
  // (fk's code: its src/ and this CLI; in an app, under node_modules anyway)
  const fkOwn = [resolve(import.meta.dir, "../..") + sep, dirname(CLI) + sep];
  // (a file's path: not node:fs nor bun:sqlite)
  const ours = (key: string) =>
    (key.startsWith("/") || /^[A-Za-z]:[\\/]/.test(key)) && !/[\\/]node_modules[\\/]/.test(key) && (key.startsWith(own) || !fkOwn.some((d) => key.startsWith(d)));
  return { root, own, ours, fks: (file: string) => fkOwn.some((d) => file.startsWith(d)) && !file.startsWith(own) };
}
