import { render, signal } from "fk";
import { ids, type AnimateApp } from "../shared";

const rows = signal<number[]>([]);
render(() => <ul>{rows.value.map((i) => <li class="row">{i}</li>)}</ul>, document.getElementById("main")!);
(window as any).app = { show: () => (rows.value = ids), hide: () => (rows.value = []) } satisfies AnimateApp;
