// An fk page with no sound: its runtime (a signal), which fk/sound uses.
import { signal } from "fk";
import { set } from "./shared";
const on = signal(false);
set({ play: () => void (on.value = !on.value) });
