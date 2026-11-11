import { clicks } from "./store";
export const Counter = () => <button onClick={() => clicks.value++}>version one: {clicks.value}</button>;
