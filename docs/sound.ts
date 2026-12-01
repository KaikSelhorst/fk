// The site's sounds (fk/sound): short notes when something happens, in an
// animation (a packet leaves, one arrives, a diagram restarts) or by the
// reader's hand (a link followed, code copied, the theme changed). Off by
// default, the reader's choice kept in this browser. Its own sound: in F, two
// timbres of its own (wood for taps, glass for what lands or turns on); notes
// of one scale, arrivals within 100 ms one chord (fk/sound does both).
import { memo } from "fk";
import { sounds, soundSetting } from "fk/sound";

const KEY = "fk-docs:sound";

/** Whether the site plays sounds: off until the reader turns it on (the diagrams watch it). */
export const sound = memo(() => soundSetting.value === "on");

/** Two timbres of the site's own, from their harmonics: wood (the 1st, 4th and 10th, a marimba's) and glass (odd ones, hollow). */
const wood = [1, 0, 0, 0.42, 0, 0, 0, 0, 0, 0.1];
const glass = [1, 0, 0.2, 0, 0.07, 0, 0.03];

/** What happened: each has its own sound, in F (fk's key). */
const ui = sounds(
  {
    // a packet leaves: a wooden tap, walking up the scale
    send: { notes: "scale", octave: 5, wave: wood, length: 0.13, volume: 0.24 },
    // packets land: glass, those that land together one chord
    arrive: { notes: "chord", octave: 4, wave: glass, attack: 0.012, length: 0.9, volume: 0.3 },
    // a diagram starts over: wood, down F major
    restart: { notes: ["C5", "A4", "F4"], wave: wood, gap: 0.065, length: 0.16, volume: 0.24 },
    // sound turned on: glass, up F major
    on: { notes: ["F4", "C5", "F5"], wave: glass, gap: 0.06, length: 0.4, volume: 0.22 },
    // a link followed, many times a visit: the lightest tap, high (wood without its 10th, ~14 kHz up there)
    nav: { notes: "scale", octave: 6, wave: [1, 0, 0, 0.3], length: 0.06, volume: 0.09 },
    // code copied: two glass notes, a sixth up
    copy: { notes: ["C5", "A5"], wave: glass, gap: 0.05, length: 0.3, volume: 0.2 },
    // a diagram paused or played: one tap
    toggle: { notes: ["F5"], wave: wood, length: 0.08, volume: 0.16 },
    // the light theme: up into the light; the dark one: down
    light: { notes: ["A5", "C6", "F6"], wave: glass, gap: 0.04, length: 0.22, volume: 0.13 },
    dark: { notes: ["F4", "C4"], wave: glass, gap: 0.07, length: 0.35, volume: 0.17 },
  },
  { volume: 0.22, echo: true, key: "F" },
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
