import { Counter } from "../../Counter";

export const load = () => ({ title: "app" });

export default (p: { data: { title: string } }) => (
  <div>
    <h1>{p.data.title}</h1>
    <Counter />
  </div>
);
