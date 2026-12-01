// Howler.js, as its docs play a file: a Howl, then play().
import { Howl } from "howler";
import { set } from "./shared";
const click = new Howl({ src: ["/click.wav"] });
set({ play: () => void click.play() });
