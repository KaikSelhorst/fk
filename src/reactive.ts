// fk reactive core: signals, memos and effects with glitch-free push-pull
// propagation (CLEAN/CHECK/DIRTY states) and O(1) dependency removal.

const CLEAN = 0;
const CHECK = 1;
const DIRTY = 2;
/**
 * An error went through it (its run threw, or a source's did while it was
 * being brought up to date): not up to date, but not marked either, so the
 * next change marks and queues it as if CLEAN, and the next read runs it.
 */
const FAILED = -1;
/**
 * A memo whose value is an error (see run): not CLEAN, so read() takes its
 * error on the way it already takes for a memo to bring up to date, and the
 * up-to-date read stays one test; marked by a change as if CLEAN.
 */
const ERRED = -2;

export interface Owner {
  owner: Owner | null;
  /** what it owns: one owner as is (the common case: a row's binding), more in an array */
  owned: Owner | Owner[] | null;
  /** functions, or a Selector followed by its key (see selector) */
  cleanups: unknown[] | null;
  /** only owners created by a context Provider carry one */
  context?: Record<symbol, unknown> | null;
  disposed: boolean;
}

export type Equals<T> = ((a: T, b: T) => boolean) | false;

// Fields are declared, and set in the constructors: the emitted classes have
// no field definitions (smaller), and the shape is the same, in the same order.

/** Anything that can be read and observed. Signals use this lean node directly. */
export class Source<T = unknown> {
  /** the current value (internal: `value` is the tracked accessor) */
  declare val: T;
  /** (a method's type, bivariant: any node is a Source<unknown> to the module's functions) */
  declare equals: { eq(a: T, b: T): boolean }["eq"] | false;
  /**
   * Observers interleaved with their slots: [observer, slot, observer, slot…].
   * `slot` is the position of this source in the observer's `sources`. One
   * array instead of two (a list row has thousands of these).
   */
  declare observers: (Computation | number)[] | null;
  /** signals are always CLEAN; only computations change state */
  declare state: number;
  /** id of the last run that read this node (cheap read deduplication) */
  declare seenBy: number;
  /**
   * Text nodes that show this signal, interleaved with their owners:
   * [text, owner, …]. write() sets their text itself: no binding, no flush
   * (see sink). Only signals have them; null for most. Past SINK_INDEX
   * entries, `sinkAt` indexes them, so removing one stays O(1).
   */
  declare sinks: (Text | Owner | null)[] | null;

  constructor(val: T, equals: Equals<T>) {
    this.val = val;
    this.equals = equals;
    this.observers = null;
    this.state = CLEAN;
    this.seenBy = 0;
    this.sinks = null;
  }

  /** Reads the value and, inside a computation, subscribes to it. */
  get value(): T {
    return read(this);
  }
  set value(v: T) {
    write(this, v);
  }
  /** Reads the value without subscribing (a memo is brought up to date first, as by `.value`). */
  peek(): T {
    if (this.state !== CLEAN) {
      updateIfNecessary(this as unknown as Computation);
      if (this.val === ERRORED) rethrow(this);
    }
    return this.val;
  }
  /** Called from its sink's owner's cleanups (as a Selector's): stops writing text node `t`. */
  unsubscribe(t: Text): void {
    const k = this.sinks;
    if (k === null) return;
    // a signal shown in every row of a list: rows are disposed in creation
    // order, the worst case for indexOf + splice (quadratic)
    if (k.length <= SINK_INDEX) {
      const i = k.indexOf(t);
      if (i >= 0) k.splice(i, 2);
      return;
    }
    let m = sinkAt.get(this);
    let i = m?.get(t);
    if (i === undefined) {
      // the first removal, or `t` came after the index was made: index them all
      sinkAt.set(this, (m = new Map()));
      for (let j = 0; j < k.length; j += 2) m.set(k[j] as Text, j);
      i = m.get(t);
      if (i === undefined) return;
    }
    m!.delete(t);
    // swap-remove: the last pair takes its place
    const j = k.length - 2;
    if (i !== j) {
      const last = k[j] as Text;
      k[i] = last;
      k[i + 1] = k[j + 1]!;
      m!.set(last, i);
    }
    k.length = j;
    // back to a short list: indexOf again (the index exists only past SINK_INDEX)
    if (j <= SINK_INDEX) sinkAt.delete(this);
  }
}

/** A memo or an effect: a source that also depends on other sources and owns children. */
export class Computation<T = unknown> extends Source<T> implements Owner {
  /**
   * Typed with `this`: it must be called as a method, `node.fn(prev)`, which
   * bindings rely on. A detached call (`const f = node.fn; f(prev)`) does not
   * type-check.
   */
  declare fn: { run(this: Computation<T>, prev: T): T }["run"];
  /** MEMO, RENDER (a binding, the renderer's effects: run first) or USER (`effect()`: runs after the DOM is updated) */
  declare effect: number;
  declare owner: Owner | null;
  declare owned: Owner | Owner[] | null;
  declare cleanups: unknown[] | null;
  declare disposed: boolean;
  /** Sources interleaved with their slots: [source, slot, …] (see Source.observers). */
  declare sources: (Source | number)[] | null;
  declare runId: number;

  constructor(value: T, fn: (this: Computation<T>, prev: T) => T, effect: number, equals: Equals<T>) {
    super(value, equals);
    this.fn = fn;
    this.effect = effect;
    this.owner = null;
    this.owned = null;
    this.cleanups = null;
    this.disposed = false;
    this.sources = null;
    this.runId = 0;
    this.state = DIRTY;
  }

  override get value(): T {
    return read(this);
  }
  override set value(_: T) {
    throw new Error(process.env.NODE_ENV !== "production" ? "fk: a memo is read-only, and a value was assigned to its .value: write to a signal it reads, or make it a signal() if the code sets it" : "fk: a memo is read-only");
  }
}

/** What a binding reads: a getter or a signal/memo. */
export type BindingSource = (() => unknown) | ReadonlySignal<unknown>;

/**
 * A DOM binding: an effect whose update function is shared by every binding of
 * its kind and reads its target from the node itself (`this`), so no closure is
 * allocated per binding. `E` is the target (an element, a style declaration, a
 * class list…), `S` what it reads.
 */
export class Binding<E = Element, S extends BindingSource = BindingSource> extends Computation<unknown> {
  declare el: E;
  declare src: S;
  /**
   * The attribute, property or style key it writes; for text and class
   * bindings, the argument their getter is called with: undefined, or the
   * index of a compiled expression in its template's values getter.
   */
  declare key: string | number | undefined;
  declare svg: boolean;
  /**
   * For a binding that owns its element's children: the text node it wrote
   * last, so text updates write it directly instead of reading the DOM back.
   */
  declare text: Text | null;
  constructor(fn: (this: Binding<E, S>, prev: unknown) => unknown, el: E, src: S, key: string | number | undefined, svg: boolean) {
    // The only cast of the scheme, and a sound one: the function is stored
    // typed for the base class, but run() only ever calls it as a method of
    // this very node (enforced by the `this` type on Computation.fn), so
    // `this` is always this Binding.
    super(undefined, fn as (this: Computation<unknown>, prev: unknown) => unknown, RENDER, false);
    this.el = el;
    this.src = src;
    this.key = key;
    this.svg = svg;
    this.text = null;
  }
}

/** true while direct() runs a binding: its source is a signal holding a primitive */
export let directRun = false;
let currentOwner: Owner | null = null;
let listener: Computation | null = null;
let cursor = 0;
/** sources read in this run past the stable prefix, already interleaved as [source, 0, …] */
let newSources: (Source | number)[] | null = null;
let runCounter = 0;
/** the computation untrack() set aside (its reads still its own: a write to one re-runs it, see write) */
let untracked: Computation | null = null;
/** the running effect or binding, once it wrote a signal it read in this run: it runs again (see write) */
let rerun: Computation | null = null;
/** first runs going on, one inside another (see first), and what was written since the outermost started */
let firsts = 0;
const wrote: Source[] = [];
let batchDepth = 0;
let flushing = false;
/** Effects to run: RENDER ones in `queue`, USER ones in `late`, after the DOM. */
const queue: Computation[] = [];
const late: Computation[] = [];
const MEMO = 0;
export const RENDER = 1;
const USER = 2;

/** The same value: `===`, and NaN is NaN (a NaN written over NaN is no change, as Object.is has it; 0 and -0 the same, as `===`). */
const defaultEquals = <T>(a: T, b: T) => a === b || (a !== a && b !== b);

// ---------------------------------------------------------------------------
// Dependency tracking
// ---------------------------------------------------------------------------

function track(src: Source) {
  const l = listener!;
  if (src.seenBy === l.runId) return;
  src.seenBy = l.runId;
  if (newSources === null) {
    const s = l.sources;
    if (s !== null && s[cursor * 2] === src) {
      cursor++;
      return;
    }
    // built in the final interleaved shape, so a first run adopts it as is
    newSources = [src, 0];
  } else {
    newSources.push(src, 0);
  }
}

/** Whether `l` (the computation whose run is tracking) read `src` in this run: its sources so far. */
function readBy(l: Computation, src: Source): boolean {
  const s = l.sources;
  if (s !== null) for (let i = 0; i < cursor; i++) if (s[2 * i] === src) return true;
  if (newSources !== null) for (let i = 0; i < newSources.length; i += 2) if (newSources[i] === src) return true;
  return false;
}

/** The computation whose reads `newSources` are, when nothing is tracked: the nearest one around the current owner. */
function reader(): Computation | null {
  for (let o = currentOwner; o !== null; o = o.owner) if (o instanceof Computation) return o;
  return null;
}

/**
 * Runs a new computation. What it (or what it made) wrote and its parent, still
 * running, read before: the write did not reach the parent, not subscribed
 * until its run ends, so it runs again once done (see write). Here and not
 * in run(): updates pay nothing for it.
 */
function first(node: Computation) {
  const from = wrote.length;
  firsts++;
  try {
    run(node);
  } finally {
    firsts--;
    if (wrote.length > from) {
      wroteUnder(from);
      if (firsts === 0) wrote.length = 0;
    }
  }
}

/** The computation running, to run again if it read any of `wrote` past `from`, or a memo that did, up its chain. */
function wroteUnder(from: number) {
  const l = listener ?? untracked ?? reader();
  if (newSources === null || l === null || l.effect === MEMO) return;
  const written = new Set(wrote.slice(from));
  const seen = new Set<Source>();
  for (let i = 0; i < newSources.length; i += 2)
    if (reaches(newSources[i] as Source, written, seen)) {
      rerun = l;
      return;
    }
}

/** Whether `src` is one of `written`, or a memo that read one, up its chain. */
function reaches(src: Source, written: Set<Source>, seen: Set<Source>): boolean {
  if (written.has(src)) return true;
  if (!(src instanceof Computation) || src.sources === null || seen.has(src)) return false;
  seen.add(src);
  for (let i = 0; i < src.sources.length; i += 2) if (reaches(src.sources[i] as Source, written, seen)) return true;
  return false;
}

/** Subscribes `node` to `src` as its dependency number `i`, recording slots for O(1) removal. */
function subscribe(node: Computation, src: Source, i: number) {
  const obs = src.observers;
  if (obs === null) {
    node.sources![2 * i + 1] = 0;
    src.observers = [node, i];
  } else {
    node.sources![2 * i + 1] = obs.length >> 1;
    obs.push(node, i);
  }
}

/** Removes dependency number `i` of `node`: swap-remove from the source's observers. */
function unlink(node: Computation, i: number) {
  const s = node.sources!;
  const src = s[2 * i] as Source;
  const slot = s[2 * i + 1] as number;
  const obs = src.observers!;
  const last = obs.length - 2;
  if (2 * slot < last) {
    const lastObs = obs[last] as Computation;
    const lastSlot = obs[last + 1] as number;
    obs[2 * slot] = lastObs;
    obs[2 * slot + 1] = lastSlot;
    lastObs.sources![2 * lastSlot + 1] = slot;
  }
  obs.length = last;
}

function unlinkFrom(node: Computation, from: number) {
  const s = node.sources;
  if (s === null) return;
  const count = s.length >> 1;
  for (let i = from; i < count; i++) unlink(node, i);
  s.length = from * 2;
}

// ---------------------------------------------------------------------------
// Read / write / propagation
// ---------------------------------------------------------------------------

function read<T>(node: Source<T>): T {
  // tracked first: a memo that throws while being updated is still a
  // dependency of the reader, so a later change reaches it
  if (listener !== null && listener !== node) track(node);
  // (up to date, the common case: one test, as an error is a state of its own, see ERRED)
  if (node.state !== CLEAN) {
    updateIfNecessary(node as Computation<T>);
    if (node.val === ERRORED) rethrow(node);
  }
  return node.val;
}

/** A memo's error, its value (see run), thrown to its reader: out of read, which stays small enough for the engine to inline. */
function rethrow(node: Source): never {
  throw errors.get(node)!.e;
}

/** A memo's error while it is its value (see run), and the pass it threw in. */
const errors = new WeakMap<Source, { e: unknown; pass: number }>();
/** Counts the writes: what one write brings (its flush) is one pass. */
let pass = 0;

/**
 * A memo whose value is an error, read again: in the pass it threw in (a
 * reader up its chain, the same write), the error as it is; after (a later
 * write, a read from outside any computation), it runs again, as it might
 * not throw now (what it read that is no signal).
 */
function retry(node: Computation) {
  if (errors.get(node)!.pass !== pass || (listener === null && !flushing)) {
    retries++;
    run(node);
  }
}

/** How many memos ran again for their error (see retry): one run inside another's may stale what that one read already. */
let retries = 0;

/** Whether something `node` read is to bring up to date. */
function behind(node: Computation): boolean {
  const s = node.sources;
  if (s !== null) for (let i = 0; i < s.length; i += 2) if ((s[i] as Source).state > CLEAN) return true;
  return false;
}


/**
 * fk dev's server: what is told of each signal and store made and written, to
 * warn of a module's one written for a request, which is every reader's (see
 * src/dev/shared.ts). Undefined in the browser; never called in production.
 */
export const watching = () => (globalThis as { [k: symbol]: unknown })[Symbol.for("fk.devShared")] as { made(x: object): void; wrote(x: object): void } | undefined;

function write<T>(node: Source<T>, value: T) {
  if (node.equals === defaultEquals ? node.val === value || (value !== value && node.val !== node.val) : node.equals !== false && node.equals(node.val, value)) return;
  if (process.env.NODE_ENV !== "production") watching()?.wrote(node);
  node.val = value;
  pass++;
  // written by the effect that read it, in this run: it runs again once done,
  // on its first run too (not yet an observer: subscribed when its run ends)
  // (inside untrack(): the effect it set aside; a memo run inside it since: seenBy is the memo's, a later run's id)
  // (a component's body: its region set it aside with no untrack())
  const l = listener ?? untracked ?? (newSources === null ? null : reader());
  if (firsts > 0) wrote.push(node);
  if (l !== null && l.effect !== MEMO && (node.seenBy === l.runId || (node.seenBy > l.runId && readBy(l, node)))) rerun = l;
  const obs = node.observers;
  // (before the sinks: a region a sink hands over to already shows this value)
  const n = obs === null ? 0 : obs.length;
  if (node.sinks !== null) writeSinks(node, value);
  if (n > 0) {
    for (let i = 0; i < n; i += 2) stale(obs![i] as Computation);
    if (batchDepth === 0) {
      if (process.env.NODE_ENV !== "production" && !flushing) devFlushed();
      flush();
    }
  }
}

// Dev only (removed from production builds): writes outside batch() each
// update the DOM at once, which is right for one write and wasteful for many
// in a row (a loop in a timer or a fetch callback). Event handlers are batched
// already. Warns once, the first time a task flushes WARN_AT times.
declare const process: { env: { NODE_ENV?: string } };
const WARN_AT = 100;
let devFlushes = 0;
let devWarned = false;
function devFlushed() {
  if (devFlushes++ === 0) queueMicrotask(() => (devFlushes = 0));
  else if (devFlushes === WARN_AT && !devWarned) {
    devWarned = true;
    console.warn(
      `fk: ${WARN_AT} writes outside batch() in one task, each one updated the DOM: wrap them in batch(() => { ... }) to update it once`,
    );
  }
}

/** The text a text node shows for `v` ("" for nothing: null, undefined, a boolean), or null if it is not text. */
export function textOf(v: unknown): string | null {
  return v == null || typeof v === "boolean" ? "" : isText(v) ? String(v) : null;
}

export function isText(v: unknown): v is string | number | bigint {
  const t = typeof v;
  return t === "string" || t === "number" || t === "bigint";
}

/** What takes a text sink's place when its signal stops holding text (a region, set by sink()). */
let sinkLost: (t: Text, src: Source) => void;

function writeSinks(node: Source, value: unknown) {
  const k = node.sinks!;
  const s = textOf(value);
  if (s !== null) {
    for (let i = 0; i < k.length; i += 2) (k[i] as Text).data = s;
    return;
  }
  // not text anymore (an element, a list): each node hands over to a region,
  // created in the node's owner
  node.sinks = null;
  sinkAt.delete(node);
  for (let i = 0; i < k.length; i += 2) runWithOwnerArgs(k[i + 1] as Owner | null, sinkLost, k[i] as Text, node);
}

/**
 * Positions of the sinks of signals with many (text → index in `sinks`),
 * made on the first removal past SINK_INDEX entries: removing one is then
 * O(1). Sinks added later are indexed when one of them is removed. Writes
 * and the common case (a signal shown once) never look at it.
 */
const sinkAt = new WeakMap<Source, Map<Text, number>>();
const SINK_INDEX = 64;

/**
 * Text node `t` shows signal `src` (which holds text): write() sets its text
 * directly, with no binding, queue or flush; the current owner's disposal
 * stops it. `lost` puts something else in its place if the signal stops
 * holding text.
 */
export function sink(src: Source, t: Text, lost: (t: Text, src: Source) => void): void {
  sinkLost = lost;
  const owner = currentOwner;
  if (src.sinks === null) src.sinks = [t, owner];
  else src.sinks.push(t, owner);
  if (owner === null) return;
  if (owner.cleanups === null) owner.cleanups = [src, t];
  else owner.cleanups.push(src, t);
}

// Marking is iterative too, as alien-signals does: going down a chain (one
// observer each) needs no stack; a level is saved only when siblings remain.
const staleObs: (Computation | number)[][] = [];
const staleAt: number[] = [];
let ssp = 0;

/** Marks `node` DIRTY (a source it read changed) and what depends on it CHECK. */
function stale(node: Computation) {
  if (node.state === DIRTY) return;
  if (node.state <= CLEAN && node.effect !== MEMO) (node.effect === USER ? late : queue).push(node);
  node.state = DIRTY;
  if (node.observers === null) return;
  let obs: (Computation | number)[] = node.observers;
  let i = 0;
  const base = ssp;
  for (;;) {
    if (i < obs.length) {
      const n = obs[i] as Computation;
      i += 2;
      if (n.state > CLEAN) continue; // CHECK or DIRTY already
      if (n.effect !== MEMO) (n.effect === USER ? late : queue).push(n);
      n.state = CHECK;
      const o = n.observers;
      if (o !== null && o.length > 0) {
        if (i < obs.length) {
          staleObs[ssp] = obs;
          staleAt[ssp++] = i;
        }
        obs = o;
        i = 0;
      }
      continue;
    }
    if (ssp === base) return;
    obs = staleObs[--ssp]!;
    i = staleAt[ssp]!;
  }
}

function updateIfNecessary(node: Computation) {
  if (node.disposed) {
    // (an error stays one: read() still throws it, never its marker as a value)
    if (node.state !== ERRED) node.state = CLEAN;
    return;
  }
  if (node.state === ERRED) return retry(node);
  let error: unknown = NO_ERROR;
  if (node.state === CHECK) {
    const s = node.sources;
    if (s !== null)
      for (let i = 0; ; i += 2) {
        try {
          for (; i < s.length; i += 2) {
            const src = s[i] as Source;
            // (a memo whose value is an error: as up to date, its readers already staled when it threw)
            if (src.state !== CLEAN && src.state !== ERRED) {
              updateIfNecessary(src as Computation);
              if ((node.state as number) === DIRTY) break; // the source run may have dirtied us
            }
          }
          break;
        } catch (e) {
          // a cleanup of a memo it reads threw (the memo's own error is its value, see run): the memo has
          // its new value, so this one goes on, the error thrown after it
          if (error === NO_ERROR) error = e;
          if ((node.state as number) === DIRTY) break;
        }
      }
  }
  // (nothing it read changed: up to date, its error still its value if it has one)
  if (node.state === CHECK) node.state = node.val === ERRORED ? ERRED : CLEAN;
  else if (node.state !== CLEAN) run(node); // DIRTY or FAILED
  if (error !== NO_ERROR) throw error;
}

/** No error caught (see cleanNode). */
const NO_ERROR: unknown = Symbol("fk.noError");

/** A memo's value while it is an error: no value equals it (see run). */
const ERRORED: unknown = Symbol("fk.errored");

function run(node: Computation) {
  // most memos own nothing: skip the call. A cleanup that throws: the run goes on (the node
  // stays live, its children are gone), the error thrown after it
  let cleanupError: unknown = NO_ERROR;
  const prevListener = listener;
  if (node.owned !== null || node.cleanups !== null)
    try {
      cleanNode(node, false);
    } catch (e) {
      cleanupError = e;
    }
  const prevOwner = currentOwner;
  const prevCursor = cursor;
  const prevNew = newSources;
  const prevRerun = rerun;
  currentOwner = listener = node;
  cursor = 0;
  newSources = null;
  rerun = null;
  node.runId = ++runCounter;
  node.state = CLEAN;
  const written = pass;
  const retried = retries;
  let late = false;
  let value: unknown;
  let again = false;
  let threw = false;
  try {
    value = node.fn(node.val === ERRORED ? undefined : node.val);
  } catch (e) {
    if (node.effect) throw e;
    // a memo keeps its error as its value until a source changes: each read
    // throws it (see read), none runs it again; its next value is a change
    // whatever it is (its readers saw the error)
    threw = true;
    value = ERRORED;
    errors.set(node, { e, pass });
  } finally {
    // reconcile dependencies: keep the stable prefix, replace only the tail
    // (the cast is needed: TS cannot see that track() assigns newSources)
    const added = newSources as (Source | number)[] | null;
    // disposed while it ran (it disposed its own root): unsubscribed already, nothing new kept
    if (node.disposed) {
      if (node.sources !== null) {
        unlinkFrom(node, 0);
        node.sources = null;
      }
    } else if (added !== null) {
      if (node.sources === null) adoptSources(node, added);
      else {
        unlinkFrom(node, cursor);
        const s = node.sources;
        for (let i = 0; i < added.length; i += 2) {
          const j = s.length >> 1;
          s.push(added[i]!, 0);
          subscribe(node, added[i] as Source, j);
        }
      }
    } else if (node.sources !== null && cursor < node.sources.length >> 1) {
      unlinkFrom(node, cursor);
    }
    currentOwner = prevOwner;
    listener = prevListener;
    cursor = prevCursor;
    newSources = prevNew;
    again = rerun === node;
    rerun = prevRerun;
    // staled while it ran, with nothing written: by a memo it read last time, brought up to date by one it
    // reads now. What it read is up to date, so it is too (left DIRTY, no later change would reach its readers)
    if (node.state > CLEAN && pass === written) node.state = CLEAN;
    // but a memo read here, then staled by another that ran again for its error: this one follows it
    // (left up to date, the memo's next change would stop there, already marked)
    if (retries !== retried && !node.disposed && behind(node)) {
      if (node.effect) again = true;
      else late = true;
    }
  }
  // a custom equals is not asked about a memo's first value: there is nothing
  // to compare it with (nor about any value after undefined)
  if (threw) {
    node.val = ERRORED;
    node.state = late ? CHECK : ERRED;
    // every reader runs again, and its read throws there
    const obs = node.observers;
    if (obs !== null)
      for (let i = 0; i < obs.length; i += 2) {
        const o = obs[i] as Computation;
        if (o === listener || o === untracked) continue;
        if (o.state === CHECK) o.state = DIRTY;
        else stale(o);
      }
  } else if (node.effect) {
    node.val = value;
    if (again) {
      stale(node);
      if (batchDepth === 0 && !flushing) flush();
    }
  } else if (node.equals === defaultEquals ? node.val !== value && (value === value || node.val === node.val) : node.equals === false || node.val === undefined || node.val === ERRORED || !node.equals(node.val, value)) {
    node.val = value;
    // whoever is reading this memo right now (listener, or the effect
    // untrack() set aside) already gets the new value. An observer in CHECK was marked by the write, with everything
    // below it: it only needs to become DIRTY
    const obs = node.observers;
    if (obs !== null)
      for (let i = 0; i < obs.length; i += 2) {
        const o = obs[i] as Computation;
        if (o === listener || o === untracked) continue;
        if (o.state === CHECK) o.state = DIRTY;
        else stale(o);
      }
  }
  if (late && !threw && node.state === CLEAN) node.state = CHECK;
  if (cleanupError !== NO_ERROR) throw cleanupError;
}

/**
 * First run (or a probe, see promote): adopts the tracking array itself when
 * it is the literal [source, 0] (one source: exact size, no copy, no garbage);
 * a longer one grew by push and has spare capacity, so keep an exact copy.
 */
function adoptSources(node: Computation, added: (Source | number)[]) {
  node.sources = added.length === 2 ? added : added.slice();
  for (let i = 0; i < added.length; i += 2) subscribe(node, added[i] as Source, i >> 1);
}

/** Runs dirty ancestors first, avoiding "zombie children". */
function runTop(node: Computation) {
  if (node.state === CLEAN || node.disposed) return;
  let stack: Computation[] | null = null;
  for (let o = node.owner; o !== null; o = o.owner) {
    if (o.disposed) return;
    if (o instanceof Computation && o.state !== CLEAN && o.state !== ERRED) (stack ??= []).push(o);
  }
  if (stack !== null) {
    for (let i = stack.length - 1; i >= 0; i--) {
      const a = stack[i]!;
      if (!a.disposed) updateIfNecessary(a);
    }
  }
  if (!node.disposed) updateIfNecessary(node);
}

/**
 * A binding that reads a signal directly (`<td>{cell}</td>`) has one fixed
 * dependency, already subscribed on its first run. When that signal holds a
 * primitive and the binding owns nothing, re-running it needs none of run()'s
 * bookkeeping (dependency reconciliation, owner switch, cleanup) nor the owner
 * walk of runTop() (it reads nothing but its own signal, so a parent running
 * first cannot change what it sees): call its update function directly.
 */
function direct(node: Computation): boolean {
  if (!(node instanceof Binding) || node.state !== DIRTY || node.disposed) return false;
  const src = node.src;
  if (!(src instanceof Source) || src instanceof Computation) return false;
  if (node.owned !== null || node.cleanups !== null) return false;
  const v = src.val;
  const t = typeof v;
  if (v !== null && v !== undefined && t !== "string" && t !== "number" && t !== "boolean" && t !== "bigint") return false;
  const prevListener = listener;
  listener = null; // the signal is already a source: nothing to track
  node.state = CLEAN;
  directRun = true;
  try {
    node.val = node.fn(node.val);
  } finally {
    listener = prevListener;
    directRun = false;
  }
  return true;
}

/**
 * Runs in one flush past which it is a loop: an effect or binding that writes
 * a signal it reads queues itself again forever. As Solid's limit; a real
 * update is far below it (a 10,000-cell dashboard tick runs 10,000).
 */
const LOOP = 1e6;

function flush() {
  if (flushing) return;
  flushing = true;
  let error: unknown = null;
  // the DOM first; then each user effect, the DOM caught up again before
  // the next one (an effect may write signals)
  let i = 0;
  let j = 0;
  try {
    for (;;) {
      for (; i < queue.length; i++) {
        // `i` counts every run of this flush: no counter of its own
        if (i === LOOP) loop(i, j);
        const node = queue[i]!;
          try {
            if (!direct(node)) runTop(node);
          } catch (e) {
            if (handled === null || !handled(node, e)) error ??= e;
          }
      }
      if (j === late.length) break;
      if (j === LOOP) loop(i, j);
      try {
        runTop(late[j]!); // never a binding: no direct path
      } catch (e) {
        if (handled === null || !handled(late[j]!, e)) error ??= e;
      }
      j++;
    }
  } finally {
    queue.length = 0;
    late.length = 0;
    flushing = false;
  }
  if (error !== null) throw error;
}

/**
 * A flush ran LOOP times: stops it. What it had not run yet is left FAILED
 * (not DIRTY, which no later change would queue again): the next change of
 * what it reads runs it, as for a memo that threw.
 */
function loop(i: number, j: number): never {
  for (; i < queue.length; i++) queue[i]!.state = FAILED;
  for (; j < late.length; j++) late[j]!.state = FAILED;
  throw new Error(
    process.env.NODE_ENV !== "production"
      ? "fk: an effect or binding ran 1,000,000 times in one update: it writes a signal it reads (or two of them update each other)"
      : "fk: update loop",
  );
}

// ---------------------------------------------------------------------------
// Ownership / cleanup
// ---------------------------------------------------------------------------

function cleanNode(o: Owner, unsubscribe: boolean) {
  // every child disposed and every cleanup run, even when one throws: the first error after
  let error: unknown = NO_ERROR;
  const owned = o.owned;
  if (owned !== null) {
    o.owned = null;
    if (!Array.isArray(owned)) error = attempt(disposeOwner, owned, error);
    else
      for (let i = 0; ; ) {
        // (one try around the loop: the fast path pays nothing per child)
        try {
          for (; i < owned.length; i++) disposeOwner(owned[i]!);
          break;
        } catch (e) {
          if (error === NO_ERROR) error = e;
          i++;
        }
      }
  }
  const cleanups = o.cleanups;
  if (cleanups !== null) {
    o.cleanups = null;
    // (untracked: what a cleanup reads is no dependency of whoever is running, a reader of a memo that re-runs)
    const prevListener = listener;
    listener = null;
    for (let i = 0; ; ) {
      try {
        for (; i < cleanups.length; i++) {
          const c = cleanups[i];
          if (typeof c === "function") c();
          else (c as Unsubscriber).unsubscribe(cleanups[++i], o); // a selector, a resource…
        }
        break;
      } catch (e) {
        if (error === NO_ERROR) error = e;
        i++;
      }
    }
    listener = prevListener;
  }
  if (unsubscribe && o instanceof Computation && o.sources !== null) {
    unlinkFrom(o, 0);
    o.sources = null;
  }
  if (error !== NO_ERROR) throw error;
}

/** `fn(x)`, its error kept if it is the first. */
function attempt<T>(fn: (x: T) => void, x: T, error: unknown): unknown {
  try {
    fn(x);
  } catch (e) {
    if (error === NO_ERROR) return e;
  }
  return error;
}

/** Disposes an owner and everything it owns (computations, cleanups). */
export function disposeOwner(o: Owner): void {
  if (o.disposed) return;
  o.disposed = true;
  cleanNode(o, true);
}

function adopt(o: Owner) {
  o.owner = currentOwner;
  if (currentOwner === null) return;
  const owned = currentOwner.owned;
  if (owned === null) currentOwner.owned = o;
  else if (Array.isArray(owned)) owned.push(o);
  else currentOwner.owned = [owned, o];
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** A reactive value: `count.value` reads (and tracks), `count.value = x` writes. */
export interface Signal<T> {
  value: T;
  /** reads without subscribing */
  peek(): T;
}

/** A derived value (memo): read-only. */
export interface ReadonlySignal<T> {
  readonly value: T;
  peek(): T;
}

export interface Options<T> {
  equals?: Equals<T>;
}

/**
 * Reactive value. The signal is the reactive node itself: one object, no
 * closure. In JSX, `{count}` stays reactive.
 */
export function signal<T>(value: T, options?: Options<T>): Signal<T> {
  const s = new Source<T>(value, options?.equals ?? defaultEquals);
  if (process.env.NODE_ENV !== "production") watching()?.made(s);
  return s;
}

/** Whether `v` is a signal or a memo. */
export function isSignal(v: unknown): v is ReadonlySignal<unknown> {
  return v instanceof Source;
}

/** Derived value, lazy and cached. */
export function memo<T>(fn: (prev: T | undefined) => T, options?: Options<T>): ReadonlySignal<T> {
  const node = new Computation<T>(undefined as T, fn, MEMO, options?.equals ?? defaultEquals);
  adopt(node);
  return node;
}

/**
 * Side effect; runs immediately and whenever its dependencies change, after
 * the DOM has been updated.
 */
export function effect<T>(fn: (prev: T | undefined) => T, initial?: T): () => void {
  // on the server, the page is written once: effects are for the browser
  if (onServer) return () => {};
  return start2(fn, initial, USER);
}

let onServer = false;

/** Called by fk's server layer (src/server/dom.ts): `effect()` does not run there. */
export function serverMode(): void {
  onServer = true;
}

/** An effect of the renderer (a region, a list): runs with the DOM bindings, before user effects. */
export function renderEffect<T>(fn: (prev: T | undefined) => T): void {
  start2(fn, undefined, RENDER);
}

function start2<T>(fn: (prev: T | undefined) => T, initial: T | undefined, kind: number): () => void {
  const node = new Computation<T>(initial as T, fn, kind, false);
  adopt(node);
  first(node);
  return () => disposeOwner(node);
}

/** Subscriptions of a selector; also stored in readers' cleanups (no closure per reader). */
class Selector<K> {
  // one reader per key is the common case (a list row), so a key maps to the
  // reader itself and only upgrades to a Set when a second reader shows up
  declare subs: Map<K, Computation | Set<Computation>>;
  /** the reader whose read brings it up to date: running, it sees the new value already (not staled again) */
  declare reader: Computation | null;
  constructor() {
    this.subs = new Map();
    this.reader = null;
  }

  notify(key: K) {
    const s = this.subs.get(key);
    if (s === undefined) return;
    if (s instanceof Set) {
      for (const c of s) if (c !== this.reader) stale(c);
    } else if (s !== this.reader) stale(s);
  }

  /** Hands `from`'s subscription to `key` over to `to` (see promote). */
  move(key: K, from: Computation, to: Computation) {
    const s = this.subs.get(key);
    if (s === from) this.subs.set(key, to);
    else if (s instanceof Set) {
      s.delete(from);
      s.add(to);
    }
  }

  unsubscribe(key: K, l: Computation) {
    const s = this.subs.get(key);
    if (s === l) this.subs.delete(key);
    else if (s instanceof Set) {
      s.delete(l);
      if (s.size === 0) this.subs.delete(key);
    }
  }
}

/**
 * Efficient "is this the selected key?" check. `isSelected(key)` only re-runs
 * the computations reading the previous and the next key, instead of every
 * reader of `source`. O(1) per change instead of O(n).
 */
export function selector<K>(source: ReadonlySignal<K> | (() => K)): (key: K) => boolean {
  const sel = new Selector<K>();
  const subs = sel.subs;
  let current: K;
  let ready = false;
  const node = new Computation<K>(undefined as K, (prev) => {
    const value = access(source);
    current = value;
    if (ready && prev !== value) {
      sel.notify(prev);
      sel.notify(value);
    }
    return value;
  }, RENDER, false);
  adopt(node);
  run(node);
  ready = true;
  return (key: K) => {
    const l = listener;
    if (l !== null) {
      const s = subs.get(key);
      let added = true;
      if (s === undefined) subs.set(key, l);
      else if (s instanceof Set) {
        if (s.has(l)) added = false;
        else s.add(l);
      } else if (s !== l) subs.set(key, new Set([s, l]));
      else added = false;
      // the pair (selector, key) in the reader's cleanups unsubscribes it on re-run/dispose
      if (added) {
        if (l.cleanups === null) l.cleanups = [sel, key];
        else l.cleanups.push(sel, key);
      }
    }
    // written but not run yet (in a batch, a handler): run now, as a memo would
    if (node.state !== CLEAN) {
      sel.reader = l;
      try {
        updateIfNecessary(node);
      } finally {
        sel.reader = null;
      }
    }
    return key === current;
  };
}

/** Creates a closure-free DOM binding (see `Binding`) and runs it once. */
export function bind<E, S extends BindingSource>(
  fn: (this: Binding<E, S>, prev: unknown) => unknown,
  el: E,
  src: S,
  key: string | number | undefined,
  svg: boolean,
  /** what the element already shows: the first run gets it as `prev` */
  shown?: unknown,
): void {
  const node = new Binding<E, S>(fn, el, src, key, svg);
  node.val = shown;
  adopt(node);
  first(node);
}

/** Groups writes: effects run only once at the end. */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  let result: T;
  try {
    result = fn();
  } catch (e) {
    flushAfter(e);
  }
  if (--batchDepth === 0) flush();
  return result!;
}

/**
 * The end of a batch whose function threw `e`: its writes flushed, then `e`
 * thrown. An effect that throws in that flush does not replace it: reported
 * on its own (reportError: the console, the window's error event).
 */
function flushAfter(e: unknown): never {
  if (--batchDepth === 0)
    try {
      flush();
    } catch (late) {
      globalThis.reportError?.(late);
    }
  throw e;
}

/** Runs without tracking dependencies. */
export function untrack<T>(fn: () => T): T {
  if (listener === null) return fn();
  const prev = listener;
  const prevUntracked = untracked;
  listener = null;
  untracked = prev;
  try {
    return fn();
  } finally {
    listener = prev;
    untracked = prevUntracked;
  }
}

// ---------------------------------------------------------------------------
// Probing (compiled live expressions)
// ---------------------------------------------------------------------------

/**
 * The node each probe reads as (the listener), one per nesting level: an
 * expression that wires a template right away (`resolve()`, a Provider)
 * probes inside a probe, and each must keep its own run id and selector
 * subscriptions. Almost always only the first one exists.
 */
const probeNodes: Computation<unknown>[] = [];
let probeDepth = 0;
/** the node of the last finished probe: what probeLive, promote and probeDrop look at */
let probeNode: Computation<unknown> | null = null;
/** what the last probe read, interleaved as [source, 0, …] like a run's new sources */
let probed: (Source | number)[] | null = null;

/** Forgets the last probe (its value is bound some other way): selector reads subscribed the probe node itself. */
export function probeDrop(): void {
  probed = null;
  const n = probeNode;
  if (n === null || n.cleanups === null) return;
  const c = n.cleanups;
  n.cleanups = null;
  for (let i = 0; i < c.length; i += 2) (c[i] as Selector<unknown>).unsubscribe(c[i + 1], n);
}

/**
 * Evaluates `fn(a, b)` collecting what it reads, without creating anything: a
 * compiled expression such as `{row.id}` that reads nothing is then handled
 * as the plain value it is. Read the outcome with probeLive().
 */
export function probe<A, B>(fn: (a: A, b: B) => unknown, a: A, b: B): unknown {
  if (probeLive()) probeDrop();
  // (no last probe while this one runs: a probe inside it must not drop
  // what this one has read so far)
  probeNode = null;
  const node = (probeNodes[probeDepth++] ??= new Computation<unknown>(undefined, () => undefined, MEMO, false));
  const prevListener = listener;
  const prevCursor = cursor;
  const prevNew = newSources;
  listener = node;
  cursor = 0;
  newSources = null;
  node.runId = ++runCounter;
  try {
    return fn(a, b);
  } finally {
    probeDepth--;
    probeNode = node;
    probed = newSources;
    listener = prevListener;
    cursor = prevCursor;
    newSources = prevNew;
  }
}

/**
 * Set by the first store (see store.ts): for a member path (`{row.label}`)
 * showing text `s`, makes the text node a sink of the store property the probe
 * read, if that is all it read and the property is the path's own (`values(~index)`:
 * the object it reads from; a getter of another may compute from it, #400); false
 * otherwise (always, until a store exists).
 */
export let storeText: (v: unknown, s: string, parent: Node, before: Node | null, values: (i: number) => unknown, index: number) => boolean = () => false;
export function useStoreText(fn: typeof storeText): void {
  storeText = fn;
}

/** What the last probe read: [source, slot, …] (see storeText). */
export function probedSources(): (Source | number)[] | null {
  return probeNode !== null && probeNode.cleanups !== null ? null : probed;
}

/** Whether the last probe read anything: a signal, a memo or a selector. */
export function probeLive(): boolean {
  return probed !== null || (probeNode !== null && probeNode.cleanups !== null);
}

/**
 * Creates the binding of a live probed expression, already subscribed to what
 * the probe read: the expression does not run twice. The caller applies the
 * probed value; later runs go through `fn` as usual.
 */
export function promote<E, S extends BindingSource>(
  fn: (this: Binding<E, S>, prev: unknown) => unknown,
  el: E,
  src: S,
  key: string | number | undefined,
  svg: boolean,
): Binding<E, S> {
  const node = new Binding<E, S>(fn, el, src, key, svg);
  adopt(node);
  if (probed !== null) {
    adoptSources(node, probed);
    probed = null;
  }
  const p = probeNode;
  const c = p !== null ? p.cleanups : null;
  if (c !== null) {
    p!.cleanups = null;
    for (let i = 0; i < c.length; i += 2) (c[i] as Selector<unknown>).move(c[i + 1], p!, node);
    node.cleanups = c;
  }
  node.state = CLEAN;
  return node;
}

/** Same as `untrack(() => fn(arg))`, without allocating a closure (hot paths). */
export function untrackWith<A>(fn: (arg: A) => void, arg: A): void {
  const prev = listener;
  listener = null;
  try {
    fn(arg);
  } finally {
    listener = prev;
  }
}

/** Same as `batch(() => fn.call(self, arg))`, without allocating closures (event handlers). */
export function batchCall(fn: Function, self: unknown, arg: unknown): void {
  batchDepth++;
  try {
    fn.call(self, arg);
  } catch (e) {
    flushAfter(e);
  }
  if (--batchDepth === 0) flush();
}

/** Creates a root scope that is only destroyed manually via `dispose`. */
export function createRoot<T>(fn: (dispose: () => void) => T, parent: Owner | null = currentOwner): T {
  const root: Owner = { owner: parent, owned: null, cleanups: null, context: null, disposed: false };
  const prevOwner = currentOwner;
  const prevListener = listener;
  currentOwner = root;
  listener = null;
  try {
    return fn(() => disposeOwner(root));
  } finally {
    currentOwner = prevOwner;
    listener = prevListener;
  }
}

/** Something cleanups can hold without a closure (a selector, a resource): called as `unsubscribe(key, owner)`. */
export interface Unsubscriber {
  unsubscribe(key: unknown, owner: unknown): void;
}

/**
 * Starts a computation created outside this module (a subclass, such as a
 * resource): makes the current owner own it and, unless `lazy`, runs it.
 */
export function start(node: Computation, lazy: boolean): void {
  adopt(node);
  if (lazy) node.state = CLEAN;
  else first(node);
}

export function onCleanup(fn: () => void): void {
  if (currentOwner === null) return;
  if (currentOwner.cleanups === null) currentOwner.cleanups = [fn];
  else currentOwner.cleanups.push(fn);
}

/** Whether a read right now would be tracked (inside a computation or a probe). */
export function tracking(): boolean {
  return listener !== null;
}

export function getOwner(): Owner | null {
  return currentOwner;
}

/** Same as `runWithOwner(owner, () => fn(a, b))`, without allocating a closure (hot paths). */
export function runWithOwnerArgs<A, B>(owner: Owner | null, fn: (a: A, b: B) => void, a: A, b: B): void {
  const prevOwner = currentOwner;
  const prevListener = listener;
  currentOwner = owner;
  listener = null;
  try {
    fn(a, b);
  } finally {
    currentOwner = prevOwner;
    listener = prevListener;
  }
}

export function runWithOwner<T>(owner: Owner | null, fn: () => T): T {
  const prevOwner = currentOwner;
  const prevListener = listener;
  currentOwner = owner;
  listener = null;
  try {
    return fn();
  } finally {
    currentOwner = prevOwner;
    listener = prevListener;
  }
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

export interface ContextKey<T> {
  id: symbol;
  defaultValue: T;
}

/**
 * A value passed down without props (see context in dom.ts): a component
 * that gives `value` to what is inside it, and `.value`, the nearest one
 * around where it is read (else the default).
 */
export interface Context<T> extends ContextKey<T> {
  (props: { value: T; children?: any }): any;
  readonly value: T;
}

export function runWithContext<T, R>(ctx: ContextKey<T>, value: T, fn: () => R): R {
  const o: Owner = { owner: null, owned: null, cleanups: null, context: { [ctx.id]: value }, disposed: false };
  adopt(o);
  return runWithOwner(o, fn);
}

/**
 * Hands an error of `node`'s update to the nearest ErrorBoundary around it;
 * false if there is none. Set by the first ErrorBoundary (see dom.ts), so
 * apps without one carry none of it.
 */
let handled: ((node: Owner, e: unknown) => boolean) | null = null;
export function catchErrors(fn: (node: Owner, e: unknown) => boolean): void {
  handled = fn;
}

/** Tells the ErrorBoundarys around the current owner `v`, which is no error: a routes' place (see level in router.ts). */
export const tell = (v: unknown) => handled?.(currentOwner!, v);

/** An error thrown outside any computation, for `node`: to its boundary as an effect's would go, or thrown. */
export function fail(node: Owner | null, e: unknown): void {
  if (node === null || handled === null || !handled(node, e)) throw e;
}

export function readContext<T>(ctx: ContextKey<T>): T {
  for (let o = currentOwner; o !== null; o = o.owner) {
    const c = o.context;
    if (c != null && ctx.id in c) return c[ctx.id] as T;
  }
  return ctx.defaultValue;
}

/** A value, a signal of it or a getter: what `access` reads and props like `when` and `each` take. */
export type Reactive<T> = T | ReadonlySignal<T> | (() => T);

/** Reads a value that may be static, a signal/memo or a reactive getter. */
export function access<T>(v: Reactive<T>): T {
  if (v instanceof Source) return read(v) as T;
  return typeof v === "function" ? (v as () => T)() : (v as T);
}
