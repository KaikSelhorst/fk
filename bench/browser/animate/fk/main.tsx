// Idiomatic fk: enter and leave with fk/animate's fade.
import { render, signal } from "fk";
import { fade } from "fk/animate";
import { ids, type AnimateApp } from "../shared";

const rows = signal<number[]>([]);
render(() => <ul>{rows.value.map((i) => <li class="row" enter={fade} leave={fade}>{i}</li>)}</ul>, document.getElementById("main")!);
(window as any).app = { show: () => (rows.value = ids), hide: () => (rows.value = []) } satisfies AnimateApp;
