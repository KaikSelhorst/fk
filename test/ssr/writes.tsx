// Components that write, as they hydrate, a signal already shown (#455), for test/ssr.test.tsx.
import { batch, effect, For, lazy, onMount, resource, signal, store, Suspense } from "fk";

/** what only the browser has (localStorage): the writes run there */
export const kept = { now: false };
export const log: string[] = [];
export const loads = { n: 0 };

/** Runs `write` in an effect, in the browser only. */
const Cart = (p: { write: () => void }) => {
  effect(() => {
    if (kept.now) p.write();
  });
  return <b>Cart</b>;
};
const Loads = (p: { v: string }) => {
  const r = resource(async () => {
    loads.n++;
    return p.v;
  });
  return <i>{() => r.value}</i>;
};

// each called once per page: its own signals (getters where the case is also one without the compiler)
export const pages: Record<string, () => () => any> = {
  branch: () => {
    const saved = signal(false);
    return () => <main>{saved.value ? <u>Saved</u> : <i>Not saved</i>}<Cart write={() => (saved.value = true)} /><p>end</p></main>;
  },
  "getters and a signal": () => {
    const saved = signal(false);
    const s = signal<any>("a");
    return () => <main>{() => (saved.value ? <u>Saved</u> : <i>Not saved</i>)}{() => saved.value && <u>x</u>}{s} t<div>{() => (saved.value ? <u>1</u> : "0")}</div><Cart write={() => { saved.value = true; s.value = [<u>1</u>, 2]; }} /><p>end</p></main>;
  },
  "branch with no else": () => {
    const saved = signal(false);
    const name = signal("Ann");
    return () => <main>{saved.value && <div><p>Hi <span>{name.value}</span></p><button>out</button></div>}<Cart write={() => (saved.value = true)} /><p>end</p></main>;
  },
  "branch gone": () => {
    const banner = signal(true);
    return () => <main>{banner.value && <u>Banner</u>}<Cart write={() => (banner.value = false)} /><p>end</p></main>;
  },
  "an element's only child": () => {
    const saved = signal(false);
    return () => <main><div>{saved.value ? <u>Saved</u> : <i>Not saved</i>}</div><Cart write={() => (saved.value = true)} /><p>end</p></main>;
  },
  "a branch around the writer": () => {
    const saved = signal(false);
    return () => <main>{saved.value ? <u>Saved</u> : <div><h3>t</h3><Cart write={() => (saved.value = true)} /><h4>x</h4></div>}<p>end</p></main>;
  },
  "text that becomes an element": () => {
    const s = signal<any>("a");
    const n = signal(0);
    return () => <main>{s.value} t<h1>{s.value}</h1>{n.value > 0 ? <u>{n.value}</u> : "none"}<Cart write={() => { s.value = <u>el</u>; n.value = 1; }} /><p>end</p></main>;
  },
  "a store's text that becomes an element": () => {
    const s = store<{ t: any }>({ t: "a" });
    return () => <main>{s.t} t<h1>{s.t}</h1><Cart write={() => (s.t = <u>el</u>)} /><p>end</p></main>;
  },
  list: () => {
    const l = signal([1, 2]);
    return () => <main><For each={l}>{(n) => <b>{n}</b>}</For><Cart write={() => (l.value = [2, 3, 4])} /><p>end</p></main>;
  },
  "list by index": () => {
    const l = signal([1, 2]);
    return () => <main><For each={l} by="index">{(n) => <b>{n.value}</b>}</For><Cart write={() => (l.value = [2, 3, 4])} /><p>end</p></main>;
  },
  "empty list, its fallback shown": () => {
    const l = signal<number[]>([]);
    return () => <main><For each={l} fallback={<b>none</b>}>{(n) => <b>{n}</b>}</For><Cart write={() => (l.value = [1])} /><p>end</p></main>;
  },
  "list a row of its own writes": () => {
    const l = signal([1, 2]);
    const Row = (p: { n: number }) => <li><Cart write={() => (l.value = [1, 2, 3])} />{p.n}</li>;
    return () => <main><ul>{l.value.map((n) => <Row n={n} />)}</ul><p>end</p></main>;
  },
  "store's list": () => {
    const s = store({ items: [] as { t: string }[] });
    const add = () => { if (s.items.length === 0) s.items.push({ t: "a" }, { t: "b" }); };
    return () => <main>{s.items.length > 0 ? <u>{s.items.length}</u> : <i>empty</i>}<ul>{s.items.map((i) => <li>{i.t}</li>)}</ul><Cart write={add} /><p>end</p></main>;
  },
  "layout and page, in a Suspense": () => {
    const saved = signal(false);
    const Layout = (p: { children?: any }) => <div><nav>{saved.value ? <a href="/me">me</a> : <b>sign in</b>}</nav><Suspense fallback="...">{p.children}</Suspense><footer>f</footer></div>;
    return () => <Layout><article><h1>Page</h1><Cart write={() => (saved.value = true)} /></article></Layout>;
  },
  "write in the component's body, in batch()": () => {
    const titles = signal<string[]>([]);
    const saved = signal(false);
    const Section = (p: { t: string }) => {
      if (kept.now) {
        titles.value = [...titles.peek(), p.t];
        batch(() => (saved.value = true));
      }
      return <h2>{p.t}</h2>;
    };
    return () => <main>{saved.value ? <u>Saved</u> : <i>Not saved</i>}<nav>{titles.value.map((t) => <a>{t}</a>)}</nav><Section t="A" /><Section t="B" /><p>end</p></main>;
  },
};

/** What the write brings has a resource too: it takes no other's value. */
export const Resources = () => {
  const saved = signal(false);
  const s = signal<any>("text");
  return <main>{() => saved.value ? <Loads v="branch" /> : <u>no</u>}{s}<Cart write={() => { saved.value = true; s.value = <Loads v="text" />; }} /><Loads v="own" /></main>;
};

/** Mounted and written, in order. */
export const Order = () => {
  const saved = signal(false);
  effect(() => void log.push(`effect ${saved.value}`));
  onMount(() => void log.push(`mounted ${saved.value}`));
  return <main>{() => saved.value ? <u>Saved</u> : <i>Not saved</i>}<Cart write={() => (saved.value = true)} /></main>;
};

export const saved = signal(false);
/** Throws once it has written: hydrate() does. */
export const Throws = () => {
  const Fails = () => {
    if (kept.now) throw new Error("no data");
    return <p>end</p>;
  };
  return <main>{() => saved.value ? <u>Saved</u> : <i>Not saved</i>}<Cart write={() => (saved.value = true)} /><Fails /></main>;
};

let arrive: (() => void) | null = null;
export const release = () => arrive!();
const late = signal(false);
const word = signal<any>("a");
/** Loaded after the page hydrates: it writes as its nodes are taken over. */
const Chart = lazy(async () => {
  if (kept.now) await new Promise<void>((r) => (arrive = r));
  return { default: () => <figure>{() => late.value ? <u>Saved</u> : <i>Not saved</i>}{word} t<Cart write={() => { late.value = true; word.value = <u>el</u>; }} /><p>end</p></figure> };
});
export const Late = () => <main><Chart /><p>after</p></main>;
