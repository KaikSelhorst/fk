// fk/sound against a fake Web Audio: what would sound (each note's pitch, wave, start and peak), when, and when not.
import { afterAll, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { file, sounds, soundSetting } from "fk/sound";

interface Note {
  freq: number;
  type: string;
  start: number;
  peak: number;
  /** when its peak is reached, from its start */
  attack?: number;
}
/** The timbres made (createPeriodicWave): each its harmonics' amplitudes. */
const timbres: number[][] = [];
const notes: Note[] = [];
const buffers: { duration: number; start: number; volume: number }[] = [];
const gains: { value: number }[] = [];
let delays = 0;
let contexts = 0;
let reduced = false;
/** The context fk/sound made. */
let last: FakeContext | undefined;

class FakeParam {
  value = 0;
  peak = 0;
  setValueAtTime() {}
  peakAt = 0;
  linearRampToValueAtTime(v: number, at: number) {
    this.peak = v;
    this.peakAt = at;
  }
  exponentialRampToValueAtTime() {}
}
class FakeNode {
  connect(n: FakeNode) {
    return n;
  }
}
class FakeContext {
  state = "running";
  currentTime = 10;
  destination = new FakeNode();
  constructor() {
    contexts++;
    last = this;
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    return Promise.resolve();
  }
  createGain() {
    const g = Object.assign(new FakeNode(), { gain: new FakeParam() });
    gains.push(g.gain);
    return g;
  }
  createDelay() {
    delays++;
    return Object.assign(new FakeNode(), { delayTime: new FakeParam() });
  }
  createOscillator() {
    const osc = Object.assign(new FakeNode(), {
      type: "sine",
      frequency: new FakeParam(),
      gain: undefined as FakeParam | undefined,
      connect: (g: any) => ((osc.gain = g.gain), g),
      setPeriodicWave: (w: { real: number[] }) => (osc.type = "custom:" + w.real.join(",")),
      start: (at: number) =>
        notes.push({ freq: Math.round(osc.frequency.value), type: osc.type, start: +(at - 10).toFixed(3), peak: +osc.gain!.peak.toFixed(4), attack: +(osc.gain!.peakAt - at).toFixed(3) }),
      stop() {},
    });
    return osc;
  }
  createBufferSource() {
    const s = Object.assign(new FakeNode(), {
      buffer: null as { duration: number } | null,
      gain: undefined as FakeParam | undefined,
      connect: (g: any) => ((s.gain = g.gain), g),
      start: () => buffers.push({ duration: s.buffer!.duration, start: this.currentTime, volume: s.gain!.value }),
    });
    return s;
  }
  createPeriodicWave(real: Float32Array) {
    const amplitudes = [...real].slice(1).map((x) => +x.toFixed(2));
    timbres.push(amplitudes);
    return { real: amplitudes };
  }
  decodeAudioData(data: ArrayBuffer) {
    return Promise.resolve({ duration: data.byteLength / 100 });
  }
}
/** What sounded since the last call (its pitch, wave, start and peak). */
const played = () => notes.splice(0).map(({ attack: _, ...n }) => n);
const allPlayed = played;

const g = globalThis as any;
const had = { window: g.window, AudioContext: g.AudioContext, matchMedia: g.matchMedia, fetch: g.fetch };
let active = true;
g.window = g;
g.AudioContext = FakeContext;
g.matchMedia = () => ({ get matches() {
  return reduced;
} });
Object.defineProperty(navigator, "userActivation", { configurable: true, get: () => ({ hasBeenActive: active }) });
const fetched: string[] = [];
g.fetch = async (url: string) => {
  fetched.push(url);
  if (url.includes("missing")) return new Response("", { status: 404 });
  return new Response(new ArrayBuffer(50));
};
afterAll(() => {
  Object.assign(g, had);
  if (had.window === undefined) delete g.window;
  delete (navigator as any).userActivation;
});

const wait = (ms = 70) => new Promise((r) => setTimeout(r, ms));
beforeEach(async () => {
  soundSetting.value = "on";
  reduced = false;
  active = true;
  await wait();
  notes.length = 0;
  buffers.length = 0;
});

describe("fk/sound", () => {
  test("off by default: nothing plays until the setting is on", async () => {
    soundSetting.value = "off";
    const ui = sounds({ tick: {} });
    ui.tick();
    expect(allPlayed()).toEqual([]);
    expect(contexts).toBe(0);
    soundSetting.value = "on";
    ui.tick();
    expect(allPlayed()).toHaveLength(1);
    expect(contexts).toBe(1);
  });

  test("a scale's notes walk up a pentatonic scale, written notes play one after the other", async () => {
    const ui = sounds({ a: { notes: "scale", octave: 5 }, b: { notes: "scale", octave: 5, wave: "triangle" }, reset: { notes: ["G4", "C4"], gap: 0.09 }, odd: { notes: ["F#4", "Bb3", 69] } });
    ui.a();
    ui.b();
    const [x, y] = played();
    // the next note each time, whichever cue walks it (C D E G A)
    expect([523, 587, 659, 784, 880]).toContain(x!.freq);
    const scale = [523, 587, 659, 784, 880, 523];
    expect(y!.freq).toBe(scale[scale.indexOf(x!.freq) + 1]!);
    expect(y!.type).toBe("triangle");
    ui.reset();
    expect(played().map(({ freq, start }) => [freq, start])).toEqual([
      [392, 0],
      [262, 0.09],
    ]);
    ui.odd();
    expect(played().map((n) => n.freq)).toEqual([370, 233, 440]);
  });

  test("cues within 100 ms make a chord, the same cue's too: its root, a third, a fifth, and no fourth note", async () => {
    const ui = sounds({ arrive: { notes: "chord", octave: 4 } });
    // three packets arriving together, and a fourth
    ui.arrive();
    ui.arrive();
    ui.arrive();
    ui.arrive();
    const [r, third, fifth, ...more] = played().map((n) => n.freq);
    expect(Math.round(12 * Math.log2(third! / r!))).toBe(4);
    expect(Math.round(12 * Math.log2(fifth! / r!))).toBe(7);
    expect(more).toEqual([]);
    // past 100 ms: a new chord
    await wait(110);
    ui.arrive();
    expect(played()).toHaveLength(1);
  });

  test("the same cue within 60 ms plays once; the call's volume against the cue's and the set's", async () => {
    const ui = sounds({ tick: { volume: 0.5 } }, { volume: 0.2 });
    ui.tick();
    ui.tick();
    expect(played()).toHaveLength(1);
    await wait();
    ui.tick({ volume: 0.5 });
    expect(played()[0]!.peak).toBe(0.25);
    // the set's own volume, on a gain of its own: two sets do not set each other's
    const other = sounds({ tick: {} }, { volume: 0.7 });
    other.tick();
    expect(gains.some((x) => x.value === 0.2)).toBe(true);
    expect(gains.some((x) => x.value === 0.7)).toBe(true);
  });

  test('"system" plays unless the reader asked for less motion; nothing before their first click, nor on the server', async () => {
    const ui = sounds({ tick: {} });
    soundSetting.value = "system";
    reduced = true;
    ui.tick();
    expect(played()).toEqual([]);
    reduced = false;
    ui.tick();
    expect(played()).toHaveLength(1);
    await wait();
    soundSetting.value = "on";
    active = false;
    ui.tick();
    expect(played()).toEqual([]);
    active = true;
    const w = g.window;
    delete g.window;
    try {
      ui.tick();
      expect(played()).toEqual([]);
    } finally {
      g.window = w;
    }
  });

  test("the reader's first press, the setting on: the context made and the sets' files fetched before a sound", async () => {
    fetched.length = 0;
    sounds({ ding: file("/ding.mp3") });
    expect(fetched).toEqual([]);
    dispatchEvent(new Event("pointerdown"));
    expect(fetched).toEqual(["/ding.mp3"]);
    // the first press only
    dispatchEvent(new Event("pointerdown"));
    expect(fetched).toEqual(["/ding.mp3"]);
  });

  test("a file is fetched once, with the set's other files at its first sound, then plays at once", async () => {
    fetched.length = 0;
    const ui = sounds({ done: file("/done.mp3"), click: file("/click.mp3"), tick: {} });
    expect(fetched).toEqual([]);
    ui.tick();
    expect(fetched).toEqual(["/done.mp3", "/click.mp3"]);
    ui.done({ volume: 0.5 });
    await wait(5);
    expect(buffers).toEqual([{ duration: 0.5, start: 10, volume: 0.5 }]);
    await wait();
    ui.done();
    await wait(5);
    expect(fetched).toEqual(["/done.mp3", "/click.mp3"]);
    expect(buffers).toHaveLength(2);
  });

  test("a file that cannot be fetched is said once, and plays nothing", async () => {
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    try {
      const ui = sounds({ gone: file("/missing.mp3") });
      ui.gone();
      await wait();
      ui.gone();
      await wait(5);
      expect(buffers).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toContain("/missing.mp3");
    } finally {
      warn.mockRestore();
    }
  });

  test("a note that is not one throws as the set is made, naming the form", () => {
    expect(() => sounds({ bad: { notes: ["H2"] } })).toThrow('fk/sound: "H2" is not a note: a letter, # or b, an octave ("C5", "F#4", "Bb3"), or a MIDI number');
  });

  test("a sound of the app's own gets the context, the set's output and the call's volume; its end keeps the audio running", async () => {
    const calls: number[] = [];
    const timers: number[] = [];
    const set = spyOn(globalThis, "setTimeout").mockImplementation(((_: () => void, ms: number) => (timers.push(ms), 0)) as any);
    try {
      // a module of its own: its idle timer not already set by the tests before
      const fresh: typeof import("fk/sound") = await import("../src/sound.ts?own" as string);
      fresh.soundSetting.value = "on";
      const ui = fresh.sounds({ noise: (audio, out, volume) => (calls.push(volume), expect(out).toBeDefined(), audio.currentTime + 1) });
      ui.noise({ volume: 0.4 });
      await Promise.resolve();
      await Promise.resolve();
      expect(calls).toEqual([0.4]);
      expect(Math.round(timers.at(-1)!)).toBe(31000);
    } finally {
      set.mockRestore();
    }
  });

  test("a file written as a string is an error naming file()", () => {
    expect(() => sounds({ done: "/done.mp3" } as any)).toThrow('fk/sound: the cue "done" is a string: a file\'s sound is file("/done.mp3"), imported from fk/sound with sounds');
  });

  test("a browser that does not resume outside a click: the sound is dropped, not played late with the next", async () => {
    const fresh: typeof import("fk/sound") = await import("../src/sound.ts?resume" as string);
    fresh.soundSetting.value = "on";
    const ui = fresh.sounds({ tick: {} });
    ui.tick();
    played();
    const ctx = last!;
    const resume = ctx.resume;
    // suspended, and resuming only after 200 ms (as Safari would, at the next click)
    ctx.state = "suspended";
    ctx.resume = () => new Promise((r) => setTimeout(() => ((ctx.state = "running"), r()), 200));
    try {
      await wait();
      ui.tick();
      await wait(250);
      expect(played()).toEqual([]);
      // resumed within 150 ms: played
      ctx.state = "suspended";
      ctx.resume = () => new Promise((r) => setTimeout(() => ((ctx.state = "running"), r()), 20));
      await wait();
      ui.tick();
      await wait(40);
      expect(played()).toHaveLength(1);
    } finally {
      ctx.resume = resume;
      ctx.state = "running";
    }
  });

  test("a key moves the scale and the chord, not the notes written", () => {
    const c = sounds({ s: { notes: "scale", octave: 4 }, w: { notes: ["C4"] } });
    const d = sounds({ s: { notes: "scale", octave: 4 }, w: { notes: ["C4"] } }, { key: "D" });
    c.s();
    d.s();
    const [x, y] = played().map((n) => n.freq);
    // the next note of the scale, two semitones up
    const scale = [262, 294, 330, 392, 440, 523];
    expect(Math.round(12 * Math.log2(y! / scale[scale.indexOf(x!) + 1]!))).toBe(2);
    c.w();
    d.w();
    expect(played().map((n) => n.freq)).toEqual([262, 262]);
    expect(() => sounds({ s: {} }, { key: "H" })).toThrow('"H0" is not a note');
  });

  test("a timbre of harmonics, made once for its cue; an attack of its own", async () => {
    timbres.length = 0;
    const ui = sounds({ wood: { notes: ["F4"], wave: [1, 0, 0, 0.4], attack: 0.02 } });
    ui.wood();
    await wait();
    ui.wood();
    const n = notes.splice(0);
    expect(n.map((x) => x.type)).toEqual(["custom:1,0,0,0.4", "custom:1,0,0,0.4"]);
    expect(timbres).toEqual([[1, 0, 0, 0.4]]);
    expect(n[0]!.attack).toBe(0.02);
    // the default: a tap
    sounds({ tap: {} }).tap();
    expect(notes.splice(0)[0]!.attack).toBe(0.006);
    // as long as the note: 4/5 of it, time left to decay (#184)
    sounds({ swell: { attack: 0.3, length: 0.1 } }).swell();
    expect(notes.splice(0)[0]!.attack).toBe(0.08);
  });

  test("an echo only when asked", () => {
    const before = delays;
    sounds({ a: {} }).a();
    expect(delays).toBe(before);
    sounds({ a: {} }, { echo: true }).a();
    expect(delays).toBe(before + 1);
  });

  test("the audio is suspended after 30 s of silence, and runs again with the next sound", async () => {
    const timers: { fn: () => void; ms: number }[] = [];
    const set = spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms: number) => (timers.push({ fn, ms }), 0)) as any);
    try {
      const fresh: typeof import("fk/sound") = await import("../src/sound.ts?suspend" as string);
      fresh.soundSetting.value = "on";
      const ui = fresh.sounds({ long: { notes: ["C4"], length: 2 }, next: { notes: ["E4"] } });
      ui.long();
      const ctx = last!;
      // one timer, at the note's end (its 2 s and release) and 30 s
      expect(timers).toHaveLength(1);
      expect(Math.round(timers[0]!.ms)).toBe(Math.round((2 + 0.05 + 30) * 1000));
      // another sound sets no timer of its own
      await Bun.sleep(70);
      ui.next();
      expect(timers).toHaveLength(1);
      // fired early (a sound since): set again for what is left, not suspended
      ctx.currentTime += 20;
      timers[0]!.fn();
      expect(ctx.state).toBe("running");
      expect(timers).toHaveLength(2);
      expect(Math.round(timers[1]!.ms)).toBe(Math.round((2 + 0.05 + 30 - 20) * 1000));
      // 30 s after the last sound: suspended
      ctx.currentTime += 20;
      timers[1]!.fn();
      expect(ctx.state).toBe("suspended");
      played();
      // the next sound runs it again, and plays once it runs
      ui.long();
      expect(ctx.state).toBe("running");
      await Promise.resolve();
      expect(played()).toHaveLength(1);
    } finally {
      set.mockRestore();
    }
  });
});

// types: each cue's function named by its key (checked by tsc, never run)
export const types = () => {
  const ui = sounds({ send: { notes: "scale" }, done: file("/done.mp3") });
  ui.send();
  ui.done({ volume: 0.5 });
  // @ts-expect-error: no such cue
  ui.missing?.();
  // @ts-expect-error: a wave the platform does not have
  sounds({ x: { wave: "noise" } });
  // @ts-expect-error: a file is file(url)
  sounds({ x: "/x.mp3" });
};
