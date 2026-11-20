// written by fk: the routes' types, which fk dev and fk build write into .fk/ (commit this file)
/// <reference path="./.fk/routes.d.ts" />

// CSS imported from code: a CSS module's classes, by their names in the file
// (each the name it has on the page, unique to the file), and global CSS
declare module "*.module.css" {
  const classes: { readonly [name: string]: string };
  export default classes;
}
declare module "*.css" {}
