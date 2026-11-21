// What the server and the browser render differently, for test/ssr.test.tsx.
import { signal } from "fk";

export const label = signal("server");
export const flag = signal(false);

export const Page = () => (
  <div>
    <p>{() => label.value}</p>
    {() => ((flag.value) ? <>
      <b>yes</b>
    </> : <i>no</i>)}
  </div>
);
