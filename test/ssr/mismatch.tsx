// What the server and the browser render differently, for test/ssr.test.tsx.
import { Show, signal } from "fk";

export const label = signal("server");
export const flag = signal(false);

export const Page = () => (
  <div>
    <p>{() => label.value}</p>
    <Show when={() => flag.value} fallback={<i>no</i>}>
      <b>yes</b>
    </Show>
  </div>
);
