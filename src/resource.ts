// resource(): async data as a signal, with loading and error states.
// Its own module: an app that never calls it does not include it.
//
// Per resource: one node, which is both the value (a signal: `.value` is a
// plain signal read) and the computation that tracks the source and reloads
// (a shared function: no closure). The state signal behind `loading` and
// `error` is only created if they are read. Per load: an info object; the
// AbortController only if the fetcher reads `signal`; the two callbacks of `then`.

import {
  access,
  batchCall,
  Computation,
  RENDER,
  isSignal,
  signal,
  Source,
  start,
  untrackWith,
  readContext,
  type ContextKey,
  type ReadonlySignal,
  type Signal,
} from "./reactive";

declare const process: { env: { FK_BROWSER?: string } };

/** What a fetcher gets besides the source value. */
export interface FetchInfo<T> {
  /** aborted when a newer load starts, on `refetch`, or when the owner is disposed */
  readonly signal: AbortSignal;
  /** the current value (the previous result, or `initial`) */
  readonly value: T | undefined;
}

export type Fetcher<S, T> = (source: S, info: FetchInfo<Value<T>>) => T | PromiseLike<T>;

declare const called: unique symbol;
/** A server function's call result (types only): a resource fetching it holds its data. */
export interface Called<D> {
  readonly [called]?: D;
}
/** What a resource holds for what its fetcher gives: a server function's call, its data; anything else, itself (its mark, absent: unknown). */
export type Value<T> = T extends Called<infer D> ? (unknown extends D ? T : D) : T;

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
  /**
   * Server rendering and hydration: its place in the page (".0", ".0.1" in
   * the first one…, the same on both sides), how many resources and
   * boundaries it has made so far, and on the server the loads it waits for.
   */
  id: string;
  n: number;
  kids: number;
  wait?: Promise<unknown>[] | null;
}

/** A new boundary inside `parent` (null: at the page's level), placed as the server and the browser both place it. */
export function boundary(parent: Boundary | null): Boundary {
  return { count: signal(0), id: parent !== null ? parent.id + "." + parent.kids++ : "." + shared.k++, n: 0, kids: 0 };
}

/** The nearest Suspense boundary; `Suspense` (dom.ts) provides it. */
export const SuspenseContext: ContextKey<Boundary | null> = { id: Symbol("fk.suspense"), defaultValue: null };

const same = (a: unknown, b: unknown) => a === b;

/**
 * Server rendering and hydration: the resources of a page by their place,
 * the same on the server and in the browser: their Suspense boundary's id
 * and their order in it (`.0:1`), or their order outside any (`:3`; `i`
 * counts those, `k` the boundaries at the page's level). On the server
 * (fk/server), `wait` collects the loads to wait for (a boundary's own
 * `wait` when streaming) and `data` their values; in the browser, while
 * hydrating, a resource whose value the server sent starts with it and does
 * not load. On the server, `failed` collects the errors of the loads that
 * failed, by place: the next pass starts them failed instead of loading them
 * again (it is never sent to the browser). Its "!" holds the errors of the
 * routes' loads that failed (fk/routes; and what an ErrorBoundary's fallback
 * threw for one, by it), its "!!" those an ErrorBoundary got, for the log.
 */
export const shared: {
  /** a server function's call result to the resource's value or error (fk/internal/fn sets it: an app with none pays nothing) */
  c?: (p: unknown) => unknown;
  /** called once a page is hydrated, its lazy components too ($Meta sets it: an app with none pays nothing) */
  h?: () => void;
  /** in the browser, the page the router shows, another object once another is ready (fk/router sets it, for an ErrorBoundary's fallback) */
  page?: () => unknown;
  data: Record<string, unknown> | null;
  failed: Record<string, unknown> | null;
  i: number;
  k: number;
  wait: Promise<unknown>[] | null;
} = {
  data: null,
  failed: null,
  i: 0,
  k: 0,
  wait: null,
};

// states (one signal for `loading` and `error`: every change of `error` is
// also a change of `loading`, so readers of one never re-run for the other)
const IDLE = 0;
const LOADING = 1;
const FAILED = 2;

/** The second argument of a fetcher; creates the AbortController only if `signal` is read. */
class Info<T> implements FetchInfo<T> {
  declare value: T | undefined;
  declare ctrl: AbortController | null;
  constructor(value: T | undefined) {
    this.value = value;
    this.ctrl = null;
  }
  get signal() {
    return (this.ctrl ??= new AbortController()).signal;
  }
}

/** A load stopped before its fetcher read `signal`: a read after (past an await) gets an aborted one. */
const STOPPED = { abort() {}, signal: AbortSignal.abort() } as unknown as AbortController;

// The internals are module functions rather than methods: the minifier
// shortens their names, not those of methods.

class ResourceNode extends Computation<unknown> implements Resource<unknown> {
  /** IDLE, LOADING or FAILED (not `state`: Source uses that name) */
  declare phase: number;
  /** the state as a signal, created when `loading` or `error` is first read (most resources only show their value) */
  declare st: Source<number> | null;
  declare err: unknown;
  /** whether there is a value to show (a load finished, `initial` or `mutate`) */
  declare ready: boolean;
  /** the boundaries waiting for the first load (almost always one) */
  declare boundaries: Boundary[] | null;
  /** the load in flight */
  declare info: Info<unknown> | null;
  /** id of the latest load: older results are ignored */
  declare id: number;
  declare src: unknown;
  /** what it loads from: a signal, a getter or a value */
  declare source: unknown;
  declare fetcher: Fetcher<unknown, unknown>;
  /** its place among the page's resources while rendering on the server or hydrating, else null (see shared) */
  declare k: string | null;
  /** on the server: the loads its page (or its boundary, streaming) waits for */
  declare w: Promise<unknown>[] | null;

  constructor(source: unknown, fetcher: Fetcher<unknown, unknown>, initial: unknown) {
    super(initial, track, RENDER, same);
    this.source = source;
    this.fetcher = fetcher;
    this.phase = IDLE;
    this.st = null;
    this.err = undefined;
    this.ready = initial !== undefined;
    this.boundaries = null;
    this.info = null;
    this.id = 0;
    this.src = undefined;
    this.k = null;
    this.w = null;
    // its own cleanups tell it when it is disposed (see unsubscribe)
    this.cleanups = [this, undefined];
  }

  override get value(): unknown {
    // read while waiting for its first value: suspend the nearest boundary
    if (!this.ready && this.phase === LOADING) suspend(this);
    return super.value;
  }
  get loading() {
    return tracked(this) === LOADING;
  }
  get error() {
    tracked(this); // subscribe: `err` changes along with the state
    return this.err;
  }
  refetch() {
    // disposed: nothing to load into
    if (!this.disposed) untrackWith(load, this);
  }
  mutate(v: unknown) {
    this.ready = true;
    batchCall(set, this, v);
  }
  /**
   * Called from its own cleanups, as selectors are: when it is disposed, stops
   * the load in flight. A re-run (the source changed) also clears cleanups:
   * then it only registers again, and the new load replaces the old one.
   */
  override unsubscribe() {
    if (!this.disposed) {
      this.cleanups = [this, undefined];
      return;
    }
    this.id++;
    stop(this);
    release(this);
    // its load abandoned: no longer loading
    if (this.phase === LOADING) setPhase(this, IDLE);
  }
}

type Node = ResourceNode;

/** Source's `value` setter, for the module functions (`super.value =` in a method) */
const write = Object.getOwnPropertyDescriptor(Source.prototype, "value")!.set!;

function suspend(r: Node) {
  const b = readContext(SuspenseContext);
  if (b === null) return;
  const list = r.boundaries;
  if (list === null) r.boundaries = [b];
  else if (list.includes(b)) return;
  else list.push(b);
  b.count.value = b.count.peek() + 1;
}

/** Reads the phase, subscribing to it. */
function tracked(r: Node): number {
  return (r.st ??= new Source(r.phase, same)).value;
}

/** Sets the phase (inside a batch when it ends a load). */
function setPhase(r: Node, phase: number) {
  r.phase = phase;
  if (r.st !== null) r.st.value = phase;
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
  if (info === null) return;
  if (info.ctrl !== null) info.ctrl.abort();
  else info.ctrl = STOPPED;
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
    // a server function's call: its data the value, its error() the resource's error
    if (shared.c !== undefined) p = shared.c(p);
  } catch (err) {
    batchCall(fail, r, err);
    return;
  }
  if (p === null || typeof p !== "object" || typeof (p as PromiseLike<unknown>).then !== "function") {
    // on the server, a value at once is sent to the browser too (undefined
    // is not: JSON drops it, and the page needs no script for it)
    if (process.env.FK_BROWSER !== "1" && r.k !== null && r.w !== null && p !== undefined) {
      try {
        p = shared.data![r.k] = asSent(p);
      } catch (err) {
        batchCall(fail, r, err);
        return;
      }
    }
    batchCall(ok, r, p);
    return;
  }
  r.info = info;
  setPhase(r, LOADING);
  // on the server: the page waits for it, and sends its value to the browser
  const k = r.k;
  if (process.env.FK_BROWSER !== "1" && k !== null && r.w !== null) {
    // (rendered as the browser gets it)
    p = Promise.resolve(p).then(asSent);
    const data = shared.data!;
    const failed = shared.failed!;
    r.w.push(Promise.resolve(p).then((v) => (data[k] = v), (e) => (failed[k] = e)));
  }
  (p as PromiseLike<unknown>).then(
    (v) => {
      if (id === r.id) batchCall(ok, r, v);
    },
    (err) => {
      if (id === r.id) batchCall(fail, r, err);
    },
  );
}

/**
 * On the server: a resource's value as the browser hydrates it, its JSON (a Date its string, a Map
 * `{}`), so the server's HTML is the browser's; one JSON cannot carry (a BigInt) is an error that says so.
 */
function asSent(v: unknown): unknown {
  if (v === undefined) return v;
  try {
    return JSON.parse(JSON.stringify(v));
  } catch (e) {
    throw new Error(
      `fk: a resource's value goes to the browser as JSON, and this one cannot (${(e as Error).message}): give a value JSON keeps (a BigInt as a string, a Date as its ISO string, a Map as an object)`,
    );
  }
}

// The end of the latest load, each run in a batch (batchCall: no closure).
function ok(this: Node, v: unknown) {
  this.info = null;
  this.ready = true;
  this.err = undefined;
  write.call(this, v);
  setPhase(this, IDLE);
  release(this);
}
function fail(this: Node, err: unknown) {
  this.info = null;
  this.err = err;
  // a new error while already FAILED: readers of `error` must see it
  if (this.phase === FAILED) setPhase(this, IDLE);
  setPhase(this, FAILED);
  release(this);
}
/** a load of nothing (a null source) */
function none(this: Node) {
  setPhase(this, IDLE);
  release(this);
}
function set(this: Node, v: unknown) {
  write.call(this, v);
  release(this);
}

/** The function of a resource's computation: reads the source (tracked) and loads. */
function track(this: Computation<unknown>): unknown {
  const r = this as Node;
  const s = access(r.source);
  // the same source again (it ran for something else it read): nothing to load
  if (r.id !== 0 && s === r.src) return r.val;
  r.src = s;
  // its first load was done on the server: it starts with that value (see resource)
  if (r.id < 0) {
    r.id = 1;
    return r.val;
  }
  untrackWith(load, r);
  // run() stores what this returns as the value: keep the one the load may have set
  return r.val;
}

/** Loads once: `resource(() => fetch("/me").then((r) => r.json()))`. */
export function resource<T>(fetcher: (source: true, info: FetchInfo<Value<T>>) => T | PromiseLike<T>, options?: ResourceOptions<Value<T>>): Resource<Value<T>>;
/**
 * Loads whenever `source` changes: `resource(id, (id, { signal }) => …)`.
 * A `null`, `undefined` or `false` source loads nothing.
 */
export function resource<S, T>(
  source: S | ReadonlySignal<S> | (() => S),
  fetcher: Fetcher<NonNullable<Exclude<S, false>>, T>,
  options?: ResourceOptions<Value<T>>,
): Resource<Value<T>>;
export function resource(a: unknown, b?: unknown, c?: ResourceOptions<unknown>): Resource<unknown> {
  const sourced = typeof b === "function";
  const source = sourced ? a : true;
  let initial = (sourced ? c : (b as ResourceOptions<unknown> | undefined))?.initial;
  // rendering on the server or hydrating: its place among the page's resources
  const data = shared.data;
  let k: string | null = null;
  let sent = false;
  let w: Promise<unknown>[] | null = null;
  if (data !== null) {
    const bd = readContext(SuspenseContext);
    k = bd !== null ? bd.id + ":" + bd.n++ : ":" + shared.i++;
    if ((sent = k in data)) initial = data[k];
    if (process.env.FK_BROWSER !== "1") w = bd?.wait ?? shared.wait;
  }
  const failed = shared.failed;
  const r = new ResourceNode(source, (sourced ? b : a) as Fetcher<unknown, unknown>, initial);
  r.k = k;
  r.w = w;
  // a value the server loaded: no first load (an id below 0 tells track)
  if (sent) {
    r.ready = true;
    r.id = -1;
  } else if (process.env.FK_BROWSER !== "1" && failed !== null && k! in failed) {
    // its load failed in an earlier pass on the server: failed again, not loaded again
    r.id = -1;
    fail.call(r, failed[k!]);
  }
  // a reactive source is tracked: the node runs (and loads) now and on every
  // change; any other source loads once, with nothing to track
  const reactive = typeof source === "function" || isSignal(source);
  start(r, !reactive);
  if (!reactive) {
    r.src = source;
    if (r.id < 0) r.id = 0;
    else untrackWith(load, r);
  }
  return r;
}
