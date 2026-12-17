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

// an element where the server wrote another, and one the server wrote more (#194)
export const where = { client: false };
const Server = () => <p>server</p>;
const Client = () => <span>client</span>;
const Inner = () => (where.client ? <em>client</em> : <p>server</p>);
export const Swap = () => (
  <section>
    {where.client ? <Client /> : <Server />}
    <div>
      <Inner />
    </div>
  </section>
);
