export {
  signal,
  isSignal,
  memo,
  effect,
  batch,
  untrack,
  createRoot as root,
  onCleanup,
  getOwner as owner,
  runWithOwner as withOwner,
  selector,
  access,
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
  h,
  Fragment,
  FkElement,
  FkTemplate,
  $c,
  $template,
  $tpl,
  $if,
  $prop,
  $child,
  $insert,
  $ref,
  $spread,
  $merge,
  $rest,
  $class,
  $classes,
  $attr,
  $property,
  $on,
  $listen,
  $delegate,
  $m,
  $Title,
  $Meta,
  $Link,
  Status,
  Show,
  Switch,
  Match,
  Dynamic,
  Portal,
  lazy,
  Suspense,
  ErrorBoundary,
  For,
  Index,
  type Component,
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
