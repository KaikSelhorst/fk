// Router scenario shared by every implementation (fk/router, @solidjs/router,
// vue-router, react-router), each with its own idiomatic code: a nav with two
// links (#l-home, #l-about), two pages of ITEMS items each, and a /users
// layout with an index child and /users/:id. The app is served under
// /<framework>/, which each router takes as its base.
export const ITEMS = 50;
export const items = Array.from({ length: ITEMS }, (_, i) => i);

export interface RouterApp {
  /** programmatic navigation to an app path ("/about", "/users/3") */
  go(path: string): void;
}
