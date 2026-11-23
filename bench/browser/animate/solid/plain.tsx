import { createSignal, For } from "solid-js";
import { render } from "solid-js/web";
import { ids, type AnimateApp } from "../shared";

const [rows, setRows] = createSignal<number[]>([]);
render(() => <ul><For each={rows()}>{(i) => <li class="row">{i}</li>}</For></ul>, document.getElementById("main")!);
(window as any).app = { show: () => setRows(ids), hide: () => setRows([]) } satisfies AnimateApp;
