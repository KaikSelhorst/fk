// fk/sound: a file's cue.
import { file, sounds, soundSetting } from "fk/sound";
import { set } from "./shared";
soundSetting.value = "on";
const ui = sounds({ click: file("/click.wav") });
set({ play: () => ui.click() });
