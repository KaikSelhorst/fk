// resource(): async data as a signal, with loading and error states.
// Its own module: an app that never calls it does not include it.

import { access, batch, effect, onCleanup, Source, untrack, useContext, type Context, type ReadonlySignal, type Signal } from "./reactive";

/** What a fetcher gets besides the source value. */
export interface FetchInfo<T> {
  /** aborted when a newer load starts, on `refetch`, or when the owner is disposed */
  signal: AbortSignal;
  /** the current value (the previous result, or `initial`) */
  value: T | undefined;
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

class ResourceNode<S, T> extends Source<T | undefined> implements Resource<T> {
  l = new Source<boolean>(false, same);
  e = new Source<unknown>(undefined, same);
  /** whether there is a value to show (a load finished, `initial` or `mutate`) */
  ready: boolean;
  /** the boundaries waiting for the first load */
  boundaries: Boundary[] | null = null;
  ctrl: AbortController | null = null;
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
    if (!this.ready && this.l.val) this.suspend();
    return super.value;
  }
  get loading() {
    return this.l.value;
  }
  get error() {
    return this.e.value;
  }

  suspend() {
    const b = useContext(SuspenseContext);
    if (b === null) return;
    const list = this.boundaries;
    if (list === null) this.boundaries = [b];
    else if (list.includes(b)) return;
    else list.push(b);
    b.count.value = b.count.peek() + 1;
  }

  /** The first load is over (or abandoned): the boundaries stop waiting for it. */
  release() {
    const list = this.boundaries;
    if (list === null) return;
    this.boundaries = null;
    for (const b of list) b.count.value = b.count.peek() - 1;
  }

  load(s: S | undefined) {
    this.src = s;
    const id = ++this.id;
    if (this.ctrl !== null) this.ctrl.abort();
    this.ctrl = null;
    if (s == null || s === false) {
      batch(() => {
        this.l.value = false;
        this.release();
      });
      return;
    }
    const ctrl = new AbortController();
    let r: T | PromiseLike<T>;
    try {
      r = this.fetcher(s, { signal: ctrl.signal, value: this.val });
    } catch (err) {
      this.settle(undefined, err, true);
      return;
    }
    if (r === null || typeof r !== "object" || typeof (r as PromiseLike<T>).then !== "function") {
      this.settle(r as T, undefined, false);
      return;
    }
    this.ctrl = ctrl;
    this.l.value = true;
    (r as PromiseLike<T>).then(
      (v) => id === this.id && this.settle(v, undefined, false),
      (err) => id === this.id && this.settle(undefined, err, true),
    );
  }

  settle(v: T | undefined, err: unknown, failed: boolean) {
    this.ctrl = null;
    batch(() => {
      if (failed) this.e.value = err;
      else {
        this.ready = true;
        super.value = v;
        this.e.value = undefined;
      }
      this.l.value = false;
      this.release();
    });
  }

  refetch() {
    untrack(() => this.load(this.src));
  }

  mutate(v: T | undefined) {
    this.ready = true;
    batch(() => {
      super.value = v;
      this.release();
    });
  }

  dispose() {
    this.id++;
    if (this.ctrl !== null) this.ctrl.abort();
    this.ctrl = null;
    this.release();
  }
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
  const source = sourced ? a : true;
  const fetcher = sourced ? b : a;
  const options: ResourceOptions<unknown> | undefined = sourced ? c : b;
  const r = new ResourceNode<unknown, unknown>(fetcher, options?.initial);
  // the effect tracks only the source; a load reads nothing reactively
  effect(() => {
    const s = access(source);
    untrack(() => r.load(s));
  });
  onCleanup(() => r.dispose());
  return r;
}
