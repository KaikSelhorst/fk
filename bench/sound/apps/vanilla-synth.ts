// Web Audio by hand, the floor: an oscillator and a gain per note.
import { set } from "./shared";
let ctx: AudioContext | undefined;
const scale = [72, 74, 76, 79, 81];
let step = 0;
set({
  play() {
    const a = (ctx ??= new AudioContext());
    const t = a.currentTime;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.frequency.value = 440 * 2 ** ((scale[step++ % 5]! - 69) / 12);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.25, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(1e-4, t + 0.09);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + 0.14);
  },
});
