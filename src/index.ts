export {
  signal,
  memo,
  effect,
  batch,
  untrack,
  createRoot as root,
  onCleanup,
  getOwner as owner,
  runWithOwner as withOwner,
  selector,
  type Signal,
  type ReadonlySignal,
  type Reactive,
  type Owner,
  type Context,
} from "./reactive";
export {
  render,
  hydrate,
  insert,
  resolve,
  onMount,
  context,
  Status,
  Switch,
  Match,
  Dynamic,
  Portal,
  lazy,
  Suspense,
  ErrorBoundary,
  For,
  type Component,
  type FkElement,
  type FkTemplate,
} from "./dom";
export { store, unwrap } from "./store";

export { resource, type Resource, type ResourceOptions, type Fetcher, type FetchInfo } from "./resource";
export type { Children, JSX } from "./jsx-runtime";

/**
 * Events an app fires itself, typed for `on:name` by adding to this
 * interface: `declare module "fk" { interface CustomEvents { "cart-add":
 * CustomEvent<{ id: string }> } }`; any other `on:name` takes an Event.
 */
export interface CustomEvents {}
