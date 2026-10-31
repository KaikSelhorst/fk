// resource(): async data as a signal, with loading and error states.
// Its own module: an app that never calls it does not include it.
//
// Per resource: the node itself (a Source: `.value` is a plain signal read), one
// state signal shared by `loading` and `error`, and, with a reactive source, one
// binding that reloads when it changes (a shared update function: no closure).
// Per load: an info object; the AbortController only if the fetcher reads
// `signal`; the two callbacks of `then`.

import {
  access,
  batchCall,
  bind,
  directRun,
  isSignal,
  onCleanupWith,
  Source,
  untrackWith,
  useContext,
  type Binding,
  type BindingSource,
  type Context,
  type ReadonlySignal,
  type Signal,
} from "./reactive";

/** What a fetcher gets besides the source value. */
export interface FetchInfo<T> {
  /** aborted when a newer load starts, on `refetch`, or when the owner is disposed */
  readonly signal: AbortSignal;
  /** the current value (the previous result, or `initial`) */
  readonly value: T | undefined;
}

export type Fetcher<S, T> = (source: S, info: FetchInfo<T>) => T | PromiseLike<T>;

export interface ResourceOptions<T> {
  /** the value before the first load finishes; a resource with one does not suspend */
  initial?: T;
}

/**
 * Async data. `.value` is the last result (`undefined` until the first load
 * finishes, unless `initial` is given), and is a signal: `{user.value}` binds
 * directly. `loading` and `error` are reactive too.
 */
export interface Resource<T> extends ReadonlySignal<T | undefined> {
  /** whether a load is in flight */
  readonly loading: boolean;
  /** the error of the last load, if it failed (cleared by the next success) */
  readonly error: unknown;
  /** loads again with the current source */
  refetch(): void;
  /** sets the value locally (an optimistic update); an in-flight load still lands */
  mutate(value: T | undefined): void;
}

/** A Suspense boundary: how many resources it is waiting for. */
export interface Boundary {
  count: Signal<number>;
}

/** The nearest Suspense boundary; `Suspense` (dom.ts) provides it. */
export const SuspenseContext: Context<Boundary | null> = { id: Symbol("fk.suspense"), defaultValue: null };

const same = (a: unknown, b: unknown) => a === b;

// states (one signal for `loading` and `error`: every change of `error` is
// also a change of `loading`, so readers of one never re-run for the other)
const IDLE = 0;
const LOADING = 1;
const FAILED = 2;

/** The second argument of a fetcher; creates the AbortController only if `signal` is read. */
class Info<T> implements FetchInfo<T> {
  ctrl: AbortController | null = null;
  constructor(public value: T | undefined) {}
  get signal() {
    return (this.ctrl ??= new AbortController()).signal;
  }
}

// The internals are module functions rather than methods: the minifier
// shortens their names, not those of methods.

class ResourceNode<S, T> extends Source<T | undefined> implements Resource<T> {
  st = new Source<number>(IDLE, same);
  err: unknown = undefined;
  /** whether there is a value to show (a load finished, `initial` or `mutate`) */
  ready: boolean;
  /** the boundaries waiting for the first load (almost always one) */
  boundaries: Boundary[] | null = null;
  /** the load in flight */
  info: Info<T> | null = null;
  /** id of the latest load: older results are ignored */
  id = 0;
  src: S | undefined = undefined;

  constructor(
    public fetcher: Fetcher<S, T>,
    initial: T | undefined,
  ) {
    super(initial, same);
    this.ready = initial !== undefined;
  }

  get value(): T | undefined {
    // read while waiting for its first value: suspend the nearest boundary
    if (!this.ready && this.st.val === LOADING) suspend(this);
    return super.value;
  }
  get loading() {
    return this.st.value === LOADING;
  }
  get error() {
    this.st.value; // subscribe: `err` changes along with the state
    return this.err;
  }
  refetch() {
    untrackWith(load, this);
  }
  mutate(v: T | undefined) {
    this.ready = true;
    batchCall(set, this, v);
  }
  /** Called by the owner's cleanups (see onCleanupWith): stops the load in flight. */
  unsubscribe() {
    this.id++;
    stop(this);
    release(this);
  }
}

type Node = ResourceNode<any, any>;

/** Source's `value` setter, for the module functions (`super.value =` in a method) */
const write = Object.getOwnPropertyDescriptor(Source.prototype, "value")!.set!;

function suspend(r: Node) {
  const b = useContext(SuspenseContext);
  if (b === null) return;
  const list = r.boundaries;
  if (list === null) r.boundaries = [b];
  else if (list.includes(b)) return;
  else list.push(b);
  b.count.value = b.count.peek() + 1;
}

/** The first load is over (or abandoned): the boundaries stop waiting for it. */
function release(r: Node) {
  const list = r.boundaries;
  if (list === null) return;
  r.boundaries = null;
  for (let i = 0; i < list.length; i++) list[i]!.count.value = list[i]!.count.peek() - 1;
}

/** Aborts the load in flight, if its fetcher took the AbortSignal. */
function stop(r: Node) {
  const info = r.info;
  r.info = null;
  if (info !== null && info.ctrl !== null) info.ctrl.abort();
}

/** Loads with the current source (`r.src`). */
function load(r: Node) {
  const s = r.src;
  const id = ++r.id;
  stop(r);
  if (s == null || s === false) {
    batchCall(none, r, undefined);
    return;
  }
  const info = new Info(r.val);
  let p: unknown;
  try {
    p = r.fetcher(s, info);
  } catch (err) {
    batchCall(fail, r, err);
    return;
  }
  if (p === null || typeof p !== "object" || typeof (p as PromiseLike<unknown>).then !== "function") {
    batchCall(ok, r, p);
    return;
  }
  r.info = info;
  r.st.value = LOADING;
  (p as PromiseLike<unknown>).then(
    (v) => {
      if (id === r.id) batchCall(ok, r, v);
    },
    (err) => {
      if (id === r.id) batchCall(fail, r, err);
    },
  );
}

// The end of the latest load, each run in a batch (batchCall: no closure).
function ok(this: Node, v: unknown) {
  this.info = null;
  this.ready = true;
  this.err = undefined;
  write.call(this, v);
  this.st.value = IDLE;
  release(this);
}
function fail(this: Node, err: unknown) {
  this.info = null;
  this.err = err;
  // a new error while already FAILED: readers of `error` must see it
  if (this.st.val === FAILED) this.st.value = IDLE;
  this.st.value = FAILED;
  release(this);
}
/** a load of nothing (a null source) */
function none(this: Node) {
  this.st.value = IDLE;
  release(this);
}
function set(this: Node, v: unknown) {
  write.call(this, v);
  release(this);
}

/** The update function of a resource's binding: loads when the source changes. */
function track(this: Binding<Node>) {
  const s = this.src;
  const r = this.el;
  r.src = directRun ? (s as Source).peek() : access(s);
  untrackWith(load, r);
}

/** Loads once: `resource(() => fetch("/me").then((r) => r.json()))`. */
export function resource<T>(fetcher: (source: true, info: FetchInfo<T>) => T | PromiseLike<T>, options?: ResourceOptions<T>): Resource<T>;
/**
 * Loads whenever `source` changes: `resource(id, (id, { signal }) => …)`.
 * A `null`, `undefined` or `false` source loads nothing.
 */
export function resource<S, T>(
  source: S | ReadonlySignal<S> | (() => S),
  fetcher: Fetcher<NonNullable<Exclude<S, false>>, T>,
  options?: ResourceOptions<T>,
): Resource<T>;
export function resource(a: any, b?: any, c?: any): Resource<unknown> {
  const sourced = typeof b === "function";
  const r = new ResourceNode<unknown, unknown>(sourced ? b : a, (sourced ? c : b)?.initial);
  onCleanupWith(r, undefined);
  if (sourced && (typeof a === "function" || isSignal(a))) bind(track, r, a as BindingSource, undefined, false);
  else {
    r.src = sourced ? a : true;
    untrackWith(load, r);
  }
  return r;
}
