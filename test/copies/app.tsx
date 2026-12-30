// An app built apart, twice on one page (#659), for test/dom.test.tsx: each build has its own copy of fk.
import { effect, render, signal } from "fk";

export function start(root: Element) {
  const n = signal(0), a = signal(0), b = signal(0), pick = signal("x"), seen: string[] = [];
  const App = () => {
    effect(() => void seen.push(`${a.value}${b.value}`));
    return (
      <section>
        <button onClick={() => n.value++}>{n.value}</button>
        <button onClick={(e) => (e.stopPropagation(), a.value++, b.value++)}>both</button>
        <ul listbox={pick} aria-label="Pick">{["x", "y"].map((v) => <li option={pick} value={v}>{v}</li>)}</ul>
      </section>
    );
  };
  return { stop: render(<App />, root), n, seen };
}
