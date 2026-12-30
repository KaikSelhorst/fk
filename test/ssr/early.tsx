// A form and what opens, as the reader changes them before the script runs (#625), for test/ssr.test.tsx.
import { For, signal } from "fk";

export const state = () => ({
  text: signal("was"), news: signal(false), color: signal("red"), city: signal("a"), own: signal("a"), size: signal<string | undefined>(undefined), at: signal(150), bio: signal("hi"), free: signal(""),
  more: signal(false), less: signal(true), section: signal<string | null>("one"), n: signal("5"), told: [] as string[],
});
export type State = ReturnType<typeof state>;

export const Form = (p: { s: State }) => {
  const s = p.s;
  const say = (e: Event) => void s.told.push(`${(e.currentTarget as Element).id} ${e.type}`);
  return (
    <form>
      <input id="text" value={s.text.value} onInput={(e) => ((s.text.value = e.currentTarget.value), say(e))} onChange={say} />
      <input id="free" onInput={(e) => (s.free.value = e.currentTarget.value)} />
      <input id="n" type="number" value={s.n.value} onInput={say} />
      <input id="news" type="checkbox" checked={s.news.value} onChange={(e) => ((s.news.value = e.currentTarget.checked), say(e))} />
      <For each={["red", "green"]}>{(c: string) => <input id={c} type="radio" name="color" value={c} checked={s.color.value === c} onChange={(e) => ((s.color.value = c), say(e))} />}</For>
      <select id="city" value={s.city.value} onChange={(e) => ((s.city.value = e.currentTarget.value), say(e))}>
        <option value="a">A</option>
        <option value="b">B</option>
      </select>
      <select id="own" onChange={(e) => (s.own.value = e.currentTarget.value)}>
        <option value="a" selected={s.own.value === "a"}>A</option>
        <option value="b" selected={s.own.value === "b"}>B</option>
      </select>
      <select id="size" value={s.size.value} onChange={(e) => (s.size.value = e.currentTarget.value)}>
        <option value="">Pick one</option>
        <option value="m">Medium</option>
      </select>
      <input id="at" type="range" value={s.at.value} max={200} onInput={(e) => (s.at.value = Number(e.currentTarget.value))} />
      <textarea id="bio" value={s.bio.value} onInput={(e) => (s.bio.value = e.currentTarget.value)} />
      <details id="more" open={s.more}><summary>More</summary></details>
      <details id="less" open={s.less}><summary>Less</summary></details>
      <details id="one" open={s.section} value="one"><summary>One</summary></details>
      <details id="two" open={s.section} value="two"><summary>Two</summary></details>
    </form>
  );
};
