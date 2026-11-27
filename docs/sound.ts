// The site's sounds: short notes when something happens, in an animation (a
// packet leaves, one arrives, a diagram restarts) or by the reader's hand (a
// link followed, code copied, the theme changed). Off by default, the
// reader's choice kept in this browser. Synthesized with the browser's Web
// Audio (an oscillator and a gain per note): no file, no package. The notes
// are a pentatonic scale's, so any of them together sound right; notes that
// come within 100 ms make a chord, the same one again within 60 ms is dropped.
import { signal } from "fk";

const KEY = "fk-docs:sound";

const stored = (): boolean => {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
};

/** Whether the diagrams play sounds: off until the reader turns it on. */
export const sound = signal(false);

/**
 * The reader's choice, read once the page is in the browser (the server's
 * page has it off); and the sounds of what the reader does on any page: a
 * link of the site followed (not one leaving it). One listener, on the document.
 */
export const startSound = () => {
  if (stored()) sound.value = true;
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (a !== null && a !== undefined && e.button === 0 && !a.getAttribute("rel")?.includes("external")) cue("nav");
  });
};

/** Turns sound on or off, from a click: the browser lets audio start only from one. */
export function toggleSound() {
  sound.value = !sound.peek();
  try {
    localStorage.setItem(KEY, sound.peek() ? "on" : "off");
  } catch {}
  if (sound.peek()) cue("on");
}

/** What happened: each has its own sound. */
export type Cue = "send" | "arrive" | "restart" | "on" | "nav" | "copy" | "toggle" | "light" | "dark";

let ctx: AudioContext | null = null;
let out: GainNode;

/** The audio graph, made on the first sound: a master volume, and a short echo for some space. */
function audio(): AudioContext {
  if (ctx === null) {
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = 0.22;
    const echo = ctx.createDelay();
    echo.delayTime.value = 0.11;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.22;
    const wet = ctx.createGain();
    wet.gain.value = 0.3;
    out.connect(ctx.destination);
    out.connect(echo);
    echo.connect(feedback).connect(echo);
    echo.connect(wet).connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** One note: `midi` its pitch, a fast attack and a decay to silence over `length` seconds. */
function note(midi: number, type: OscillatorType, at: number, length: number, volume: number) {
  const a = audio();
  const osc = a.createOscillator();
  osc.type = type;
  osc.frequency.value = 440 * 2 ** ((midi - 69) / 12);
  const gain = a.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

/** C D E G A: semitones above C. */
const PENTATONIC = [0, 2, 4, 7, 9];
let step = 0;
let chordAt = -1;
let chordRoot = 0;
let chordNote = 0;
const last = new Map<Cue, number>();

/** Plays the sound of `what`, if sound is on (and not the same one 60 ms ago). */
export function cue(what: Cue) {
  if (!sound.peek() || typeof window === "undefined") return;
  // the browser plays audio only once the reader has clicked on the page (sound kept on from a visit before: from the first click)
  if (navigator.userActivation?.hasBeenActive === false) return;
  const now = performance.now();
  if (now - (last.get(what) ?? -1e9) < 60) return;
  last.set(what, now);
  const t = audio().currentTime;
  switch (what) {
    case "send": {
      // a soft tick, walking up the scale
      note(72 + PENTATONIC[step++ % 5]!, "sine", t, 0.09, 0.22);
      break;
    }
    case "arrive": {
      // a note of a chord: those that land together sound as one
      if (now - chordAt > 100) {
        chordAt = now;
        chordRoot = PENTATONIC[step % 5]!;
        chordNote = 0;
      }
      note(60 + chordRoot + [0, 4, 7][chordNote++ % 3]!, "triangle", t, 0.55, 0.3);
      break;
    }
    case "restart": {
      note(67, "sine", t, 0.16, 0.25);
      note(60, "sine", t + 0.09, 0.2, 0.25);
      break;
    }
    case "on": {
      note(74, "sine", t, 0.12, 0.2);
      note(79, "sine", t + 0.07, 0.16, 0.18);
      break;
    }
    case "nav": {
      // the lightest: a link followed, many times a visit
      note(84 + PENTATONIC[step++ % 5]!, "sine", t, 0.05, 0.1);
      break;
    }
    case "copy": {
      note(76, "triangle", t, 0.1, 0.22);
      note(81, "triangle", t + 0.06, 0.22, 0.2);
      break;
    }
    case "toggle": {
      note(79, "triangle", t, 0.06, 0.16);
      break;
    }
    case "light": {
      note(72, "sine", t, 0.1, 0.18);
      note(79, "sine", t + 0.06, 0.16, 0.16);
      break;
    }
    case "dark": {
      note(67, "sine", t, 0.1, 0.18);
      note(60, "sine", t + 0.06, 0.18, 0.16);
      break;
    }
  }
}
