// A module that renders and fires an event while it runs (as an entry module
// that focuses or clicks something right after render): delegation must be
// in place before its code runs. Run in a process of its own by
// edge.test.tsx (in one with other modules, their delegation is already set).
import { container, fire } from "../dom-shim";
import { render } from "fk";

const log: string[] = [];
const root = container();
render(<button onClick={() => log.push("click")}>b</button>, root);
fire(root.firstChild, "click");
console.log(JSON.stringify(log));
