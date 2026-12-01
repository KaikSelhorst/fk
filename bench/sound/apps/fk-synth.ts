// fk/sound: a cue of the scale's notes, as its docs write it.
import { sounds, soundSetting } from "fk/sound";
import { set } from "./shared";
soundSetting.value = "on";
const ui = sounds({ tick: { notes: "scale", length: 0.09 } });
set({ play: () => ui.tick() });
