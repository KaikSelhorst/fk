// Stores: plain objects and arrays with reactivity per property.
//
//   const state = store({ rows: [], selected: -1 });
//   state.rows.push(row);          // lists (For) see the change, no copy
//   state.rows[3].label = "x";     // only what reads rows[3].label updates
//
// Cheap by design:
// - nodes are created lazily, only for the properties a computation reads: an
//   object nobody observes costs its proxy, and a read outside a computation
//   costs a property lookup;
// - the proxy lives on the object itself, under a hidden symbol key, and the
//   nodes on the proxy's own handler (no WeakMap lookup per read);
// - an array has one node for its contents, not one per index: a list over it
//   subscribes once and diffs the raw items;
// - array methods that mutate run on the raw array and notify once.
// Do multi-step changes (swapping two items) inside batch(), as event
// handlers already are: otherwise lists see the intermediate state.
import { batch, probeDrop, probedSources, sink, Source, tracking, useStoreText, watching } from "./reactive";
import { sinkToRegion, textAt } from "./dom";

/** the plain object behind a proxy; global, so lists can diff a store array raw (see dom.ts) */
const RAW = Symbol.for("fk.raw");
const PROXY = Symbol("fk.store.proxy");
/** for lists: a function giving the item at an index, read raw, as the store gives it (see dom.ts) */
const READ = Symbol.for("fk.read");
/** the node of an array's contents (every index and the length), or of an object's keys */
const ITEMS = Symbol("fk.store.items");

/** The object whose property a computation read last (see storeText). */
let by: Bag | undefined;

type Nodes = Record<PropertyKey, StoreNode>;

/** A store property: its value is always the property's own (see storeText). */
class StoreNode extends Source {}
/** An array's contents or an object's keys: its value is no property's (always 0), never a text's (see storeText). */
class ItemsNode extends Source {}

/** For the dom: a member path's text as a sink of the store property it read (see storeText in reactive.ts). */
function storeText(v: unknown, s: string, parent: Node, before: Node | null, values: (i: number) => unknown, index: number): boolean {
  const p = probedSources();
  const node = p !== null && p.length === 2 ? p[0] : null;
  // (read by the path itself, not by a getter of `row` or of what it inherits from: that one's value may be
  // computed, though the same at first. A memo's path reads two sources: this read makes nothing)
  if (!(node instanceof StoreNode) || node.val !== v || by![PROXY] !== values(~index)) return false;
  probeDrop();
  // as the dom's trySink
  sink(node, textAt(parent, s, before), sinkToRegion);
  return true;
}

const MUTATORS = new Set(["push", "pop", "shift", "unshift", "splice", "sort", "reverse", "fill", "copyWithin"]);
/** searches that compare items: run on the raw array, with a raw argument */
const SEARCHES = new Set(["indexOf", "lastIndexOf", "includes"]);
const hidden = { writable: true, configurable: true, enumerable: false };

function wrappable(v: unknown): v is object {
  // sealed and frozen objects cannot take the hidden proxy key: kept as they are
  if (v === null || typeof v !== "object" || !Object.isExtensible(v)) return false;
  if (Array.isArray(v)) return true;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** A store's object or array, read and written by any key. */
type Bag = Record<PropertyKey, unknown>;

/**
 * Each proxy has a handler of its own, which holds the object's nodes (one
 * hidden property on the object, its proxy, and no other).
 */
interface Handler extends ProxyHandler<Bag> {
  nodes: Nodes | null;
  /** it takes no new keys: frozen, maybe (see fix) */
  fixed: boolean;
}

function wrap<T extends object>(value: T): T {
  const p = (value as Bag)[PROXY] as T | undefined;
  if (p !== undefined) return p;
  const handler: Handler = Object.create(Array.isArray(value) ? arrays : objects);
  handler.nodes = null;
  handler.fixed = false;
  const proxy = new Proxy(value, handler as ProxyHandler<T>);
  Object.defineProperty(value, PROXY, { ...hidden, value: proxy });
  return proxy;
}

/** Reads `key`'s node (created on first use), so the current computation depends on it. */
function track(h: Handler, key: PropertyKey, value: unknown) {
  const n = (h.nodes ??= Object.create(null) as Nodes);
  (n[key] ??= key === ITEMS ? new ItemsNode(value, false) : new StoreNode(value, equal)).value;
}

const equal = (a: unknown, b: unknown) => a === b;

/** Notifies the node of `key`, if anything ever read it. */
function notify(h: Handler, key: PropertyKey, value: unknown) {
  const node = h.nodes?.[key];
  if (node !== undefined) node.value = value;
}

const read = (value: unknown) => (wrappable(value) ? wrap(value) : value);

/** `read` of what `target`, which takes no new keys, holds under `key`: a frozen object's as it is, as a proxy must give it. */
const readFixed = (target: object, key: PropertyKey, value: unknown) => (Object.getOwnPropertyDescriptor(target, key)?.writable === false ? value : read(value));
/** Object.freeze, seal or preventExtensions, noted on the handler: a read then costs one test (asking the object, 17% of a read). */
function fix(this: Handler, target: object): boolean {
  this.fixed = true;
  return Reflect.preventExtensions(target);
}

/**
 * A value written into a store, raw all the way down: a store's proxies
 * inside it (`state.todos = state.todos.filter(…)`: an array of them,
 * `{ ...item }`: its nested ones) are replaced by their objects, in place.
 * Otherwise the raw data holds proxies: a list sees other items than the
 * ones it has (every row made again), and structuredClone(unwrap(…)) throws.
 * An object already in a store (it has a proxy) is raw: not walked again.
 */
function raw(value: unknown, seen?: Set<object>): unknown {
  const v = unwrap(value);
  if (v === null || typeof v !== "object" || (v as Bag)[PROXY] !== undefined || !wrappable(v) || seen?.has(v)) return v;
  // (a cycle goes through an object with objects inside: each of those kept once walked; a flat row never is)
  let kept = false;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const x = v[i];
      if (x === null || typeof x !== "object") continue;
      if (!kept) (seen ??= new Set()).add(v), (kept = true);
      const r = raw(x, seen);
      if (r !== x) v[i] = r;
    }
  } else
    for (const k in v) {
      const x = (v as Bag)[k];
      if (x === null || typeof x !== "object") continue;
      if (!kept) (seen ??= new Set()).add(v), (kept = true);
      const r = raw(x, seen);
      // (a getter's: no value of the object's to replace)
      if (r !== x && Object.getOwnPropertyDescriptor(v, k)!.get === undefined) (v as Bag)[k] = r;
    }
  return v;
}

/**
 * The object's keys, its hidden proxy left out: a copy (getOwnPropertyDescriptors) is not the store's.
 * One that takes no new keys (Object.freeze, seal) has it: a proxy may not hide a key of such an object.
 */
function ownKeys(target: object): (string | symbol)[] {
  const keys = Reflect.ownKeys(target);
  if (!Object.isExtensible(target)) return keys;
  const i = keys.indexOf(PROXY);
  if (i !== -1) keys.splice(i, 1);
  return keys;
}

function ownDescriptor(target: object, key: PropertyKey): PropertyDescriptor | undefined {
  return key === PROXY && Object.isExtensible(target) ? undefined : Reflect.getOwnPropertyDescriptor(target, key);
}

const objects: ProxyHandler<Bag> = {
  get(this: Handler, target, key, receiver) {
    if (key === RAW) return target;
    // with the proxy as `this`: a getter's reads are tracked too
    const value = Reflect.get(target, key, receiver);
    // (a method, inherited: as it is; a function the object holds is a value as any, tracked)
    if (typeof key === "symbol" || (typeof value === "function" && !Object.hasOwn(target, key))) return value;
    if (tracking()) {
      track(this, key, value);
      by = target;
    }
    return this.fixed ? readFixed(target, key, value) : read(value);
  },
  set(this: Handler, target, key, value, receiver) {
    const v = raw(value);
    // its own key (`constructor` is the prototype's: a new key, as Object.keys sees it)
    const d = Object.getOwnPropertyDescriptor(target, key);
    const had = d !== undefined;
    if (!had || "value" in d) {
      // no change: only a value the object holds says so, not what a getter
      // gives (its setter runs on every write, as on a plain object)
      if (had && (d.value === v || (v !== v && d.value !== d.value))) return true;
      target[key] = v;
    }
    // a setter runs with the proxy as `this`: its writes notify too. Not
    // Reflect.set(target, key, v, receiver): it writes a plain property
    // through the proxy as well (2.75× slower in V8, measured)
    else if (d.set !== undefined) d.set.call(receiver, v);
    // (as on a plain object in a module)
    else throw new TypeError(`fk: ${String(key)} has only a getter in this store, and a value was assigned to it: write what the getter reads, or give it a setter`);
    if (process.env.NODE_ENV !== "production") watching()?.wrote(target);
    if (had) notify(this, key, v);
    else
      batch(() => {
        notify(this, key, v);
        notify(this, ITEMS, 0);
      });
    return true;
  },
  deleteProperty(this: Handler, target, key) {
    if (!Object.hasOwn(target, key)) return true;
    delete target[key];
    if (process.env.NODE_ENV !== "production") watching()?.wrote(target);
    batch(() => {
      notify(this, key, undefined);
      notify(this, ITEMS, 0);
    });
    return true;
  },
  has(this: Handler, target, key) {
    // the keys, not the key's value: adding or deleting a key notifies them,
    // even when its value is undefined before and after
    if (tracking()) track(this, ITEMS, 0);
    return key in target;
  },
  ownKeys(this: Handler, target) {
    if (tracking()) track(this, ITEMS, 0);
    return ownKeys(target);
  },
  getOwnPropertyDescriptor: ownDescriptor,
  preventExtensions: fix,
};

/** Runs an array method on the raw array, then notifies once. */
function mutate(h: Handler, target: unknown[], method: string, args: unknown[]) {
  for (let i = 0; i < args.length; i++) args[i] = raw(args[i]);
  if (process.env.NODE_ENV !== "production") watching()?.wrote(target);
  const result = (Array.prototype as unknown as Record<string, Function>)[method]!.apply(target, args);
  notify(h, ITEMS, 0);
  // splice's removed items, as pop()'s and shift()'s: the store's (a write to one is seen)
  return method === "splice" ? (result as unknown[]).map(read) : read(result);
}

const arrays: ProxyHandler<unknown[]> = {
  get(this: Handler, target, key) {
    if (key === RAW) return target;
    if (key === READ) return (i: number) => (this.fixed ? readFixed(target, i, target[i]) : read(target[i]));
    const value = (target as unknown as Bag)[key];
    if (typeof key === "symbol") return value;
    // (an array's methods: a function at an index is an item, tracked as any)
    if (typeof value === "function" && !Object.hasOwn(target, key)) {
      const h = this;
      if (MUTATORS.has(key)) return (...args: unknown[]) => mutate(h, target, key, args);
      if (SEARCHES.has(key))
        return (...args: unknown[]) => {
          if (tracking()) track(h, ITEMS, 0);
          // `from` passed only if given: lastIndexOf(x, undefined) searches from 0
          args[0] = unwrap(args[0]);
          return value.apply(target, args);
        };
      return value;
    }
    // any index or the length: one node for the whole contents
    if (tracking()) track(this, ITEMS, 0);
    return this.fixed ? readFixed(target, key, value) : read(value);
  },
  set(this: Handler, target, key, value) {
    const v = raw(value);
    const was = (target as unknown as Bag)[key];
    if ((was === v || (v !== v && was !== was)) && key in target) return true;
    (target as unknown as Bag)[key] = v;
    if (process.env.NODE_ENV !== "production") watching()?.wrote(target);
    notify(this, ITEMS, 0);
    return true;
  },
  deleteProperty(this: Handler, target, key) {
    delete (target as unknown as Bag)[key];
    if (process.env.NODE_ENV !== "production") watching()?.wrote(target);
    notify(this, ITEMS, 0);
    return true;
  },
  has(this: Handler, target, key) {
    if (tracking()) track(this, ITEMS, 0);
    return key in target;
  },
  ownKeys(this: Handler, target) {
    if (tracking()) track(this, ITEMS, 0);
    return ownKeys(target);
  },
  getOwnPropertyDescriptor: ownDescriptor,
  preventExtensions: fix,
};

/** Makes a plain object or array (and everything reachable from it) reactive. */
export function store<T extends object>(value: T): T {
  useStoreText(storeText);
  const v = raw(value) as T;
  if (process.env.NODE_ENV !== "production") watching()?.made(v);
  return wrap(v);
}

/** The plain object behind a store (or the value itself). Reading it is not tracked. */
export function unwrap<T>(value: T): T {
  return (value !== null && typeof value === "object" && ((value as Bag)[RAW] as T | undefined)) || value;
}
