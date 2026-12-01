// Tone.js, as Effect's site plays a cue: a PolySynth of Synths through a volume, started on the first sound.
import * as Tone from "tone";
import { set } from "./shared";
let synth: Tone.PolySynth | undefined;
const scale = ["C5", "D5", "E5", "G5", "A5"];
let step = 0;
set({
  play() {
    if (synth === undefined) {
      void Tone.start();
      synth = new Tone.PolySynth(Tone.Synth, { oscillator: { type: "sine" }, envelope: { attack: 0.002, decay: 0.08, sustain: 0, release: 0.1 } }).connect(new Tone.Volume(-12).toDestination());
    }
    synth.triggerAttackRelease(scale[step++ % 5]!, "32n", Tone.now(), 0.25);
  },
});
