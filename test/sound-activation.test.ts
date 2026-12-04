// fk/sound where the browser does not say whether the reader has clicked (no navigator.userActivation): it sees the first click or key itself.
// A file of its own: fk/sound keeps what it saw for the page, as the browser does.
import { afterAll, expect, test } from "bun:test";

const g = globalThis as any;
const had = { window: g.window, AudioContext: g.AudioContext, matchMedia: g.matchMedia, addEventListener: g.addEventListener };
const listeners: Record<string, (() => void)[]> = {};
let oscillators = 0;
let contexts = 0;
let resumed = 0;
g.window = g;
g.addEventListener = (type: string, fn: () => void) => (listeners[type] ??= []).push(fn);
g.matchMedia = () => ({ matches: false });
const node = () => ({ connect: (n: unknown) => n, gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} } });
g.AudioContext = class {
  constructor() {
    contexts++;
  }
  state = "suspended";
  currentTime = 0;
  destination = {};
  createGain = node;
  createOscillator = () => (oscillators++, { ...node(), frequency: { value: 0 }, start() {}, stop() {} });
  resume = () => (resumed++, (this.state = "running"), Promise.resolve());
  suspend = () => Promise.resolve();
};
const ua = Object.getOwnPropertyDescriptor(navigator, "userActivation");
Object.defineProperty(navigator, "userActivation", { configurable: true, get: () => undefined });
afterAll(() => {
  Object.assign(g, had);
  if (had.window === undefined) delete g.window;
  if (ua) Object.defineProperty(navigator, "userActivation", ua);
  else delete (navigator as any).userActivation;
});

test("nothing before the reader's first click or key; that press readies the audio, before the sound it asks for", async () => {
  // a module of its own (the other tests' already holds a context): what a page has on its first sound
  const { sounds, soundSetting }: typeof import("fk/sound") = await import("../src/sound.ts?activation" as string);
  soundSetting.value = "on";
  const ui = sounds({ tick: {} });
  ui.tick();
  expect(oscillators).toBe(0);
  expect(Object.keys(listeners).sort()).toEqual(["keydown", "pointerdown"]);
  expect(contexts).toBe(0);
  listeners.pointerdown![0]!();
  // (the button down: the context made and running, its click's sound not waiting for it)
  expect([contexts, resumed]).toEqual([1, 1]);
  await new Promise((r) => setTimeout(r, 70));
  ui.tick();
  expect(oscillators).toBe(1);
});
