// The site's sounds (fk/sound): short notes when something happens, in an
// animation (a packet leaves, one arrives, a diagram restarts) or by the
// reader's hand (a link followed, code copied, the theme changed). Off by
// default, the reader's choice kept in this browser. Notes of one pentatonic
// scale, so any of them together sound right; arrivals within 100 ms make a
// chord, the same sound again within 60 ms is dropped (fk/sound does both).
import { memo } from "fk";
import { sounds, soundSetting } from "fk/sound";

const KEY = "fk-docs:sound";

/** Whether the site plays sounds: off until the reader turns it on (the diagrams watch it). */
export const sound = memo(() => soundSetting.value === "on");

/** What happened: each has its own sound. */
const ui = sounds(
  {
    // a soft tick, walking up the scale
    send: { notes: "scale", octave: 5, length: 0.09, volume: 0.22 },
    // a note of a chord: those that land together sound as one
    arrive: { notes: "chord", octave: 4, wave: "triangle", length: 0.55, volume: 0.3 },
    restart: { notes: ["G4", "C4"], gap: 0.09, length: 0.18, volume: 0.25 },
    on: { notes: ["D5", "G5"], length: 0.14, volume: 0.2 },
    // the lightest: a link followed, many times a visit
    nav: { notes: "scale", octave: 6, length: 0.05, volume: 0.1 },
    copy: { notes: ["E5", "A5"], wave: "triangle", gap: 0.06, length: 0.16, volume: 0.22 },
    toggle: { notes: ["G5"], wave: "triangle", length: 0.06, volume: 0.16 },
    light: { notes: ["C5", "G5"], gap: 0.06, length: 0.13, volume: 0.18 },
    dark: { notes: ["G4", "C4"], gap: 0.06, length: 0.14, volume: 0.18 },
  },
  { volume: 0.22, echo: true },
);

export type Cue = keyof typeof ui;

/** Plays the sound of `what`, if sound is on. */
export const cue = (what: Cue) => ui[what]();

/**
 * The reader's choice, read once the page is in the browser (the server's
 * page has it off); and the sounds of what the reader does on any page: a
 * link of the site followed (not one leaving it). One listener, on the document.
 */
export const startSound = () => {
  try {
    if (localStorage.getItem(KEY) === "on") soundSetting.value = "on";
  } catch {}
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a[href]");
    if (a !== null && a !== undefined && e.button === 0 && !a.getAttribute("rel")?.includes("external")) cue("nav");
  });
};

/** Turns sound on or off, from a click: the browser lets audio start only from one. */
export function toggleSound() {
  soundSetting.value = soundSetting.peek() === "on" ? "off" : "on";
  try {
    localStorage.setItem(KEY, soundSetting.peek());
  } catch {}
  cue("on");
}
