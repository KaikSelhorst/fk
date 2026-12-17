// fk/sound: a UI's sounds (Web Audio). An app names its cues once, each
// synthesized (notes of one scale, so any of them together sound right), a
// file (`file(url)`) or a sound of its own, and plays one by calling it: `ui.send()`. Nothing plays while the
// reader's setting is off (the default), before their first click or key on
// the page (the browser would refuse), or on the server. The audio is
// suspended after 30 s of silence (a phone's audio output not kept open), and
// runs again with the next sound (~19 ms later, measured in Edge).
// Only what an app imports is in its bundle.
import { signal } from "./reactive";

/**
 * Whether the app's sounds play: `"off"` (the default), `"on"`, or `"system"`,
 * on unless the reader asked their system for less motion. A signal: a toggle
 * sets it; keeping it (localStorage, a cookie, the account) is the app's.
 */
export const soundSetting = signal<"off" | "on" | "system">("off");

/** A note: a name and its octave (`"C5"`, `"F#4"`, `"Bb3"`), or a MIDI number (60 is C4). */
export type Note = string | number;

/** A sound made from notes. */
export interface Synth {
  /** the notes, one after the other, `gap` apart; `"scale"` (the default): the next note of a pentatonic scale each time; `"chord"`: a note of the chord of the cues played within 100 ms (its root, third and fifth; a fourth within them is not played) */
  notes?: "scale" | "chord" | readonly Note[];
  /** the octave of `"scale"` and `"chord"`; 5 by default */
  octave?: number;
  /**
   * the wave: `"sine"` (the default), `"triangle"`, `"square"`, `"sawtooth"`, or a timbre of its own, the
   * amplitude of each harmonic from the note's own (`[1, 0, 0.4]`: the note and its third harmonic, hollow)
   */
  wave?: Exclude<OscillatorType, "custom"> | readonly number[];
  /** seconds to the note's peak; 0.006 by default (a tap: longer is softer), at most 4/5 of its length */
  attack?: number;
  /** each note's length, seconds; 0.1 by default */
  length?: number;
  /** seconds between the notes; 0.07 by default */
  gap?: number;
  /** 0–1, against the set's; 1 by default */
  volume?: number;
}

/**
 * A sound of the app's own, in Web Audio: given the context, the set's output (connect to it) and the call's
 * volume, it plays, and gives when it ends (the context's time: the audio is suspended 30 s after). `file(url)` is one.
 */
export type Play = ((audio: AudioContext, out: AudioNode, volume: number) => number | void | Promise<number | void>) & {
  /** fetches what it plays, with the reader's first press or the set's first sound */
  load?: (audio: AudioContext) => unknown;
};

/** A cue: a sound made from notes, or one of the app's own (`file(url)`). */
export type Cue = (Synth & object) | Play;

/** A set's options. */
export interface SoundsOptions {
  /** 0–1; 0.25 by default */
  volume?: number;
  /** an echo after each sound, for some space; none by default */
  echo?: boolean;
  /** the key of `"scale"` and `"chord"`: `"C"` by default, or `"D"`, `"F#"`, `"Bb"`… (notes written stay as written) */
  key?: string;
}

/** A cue's options when played. */
export interface PlayOptions {
  /** 0–1, against the cue's; 1 by default */
  volume?: number;
}

/** C D E G A: semitones above C. */
const PENTATONIC = [0, 2, 4, 7, 9];
/** A note's MIDI number. */
const midi = (n: Note): number => {
  if (typeof n === "number") return n;
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(n);
  if (m === null) throw new Error(process.env.NODE_ENV !== "production" ? `fk/sound: "${n}" is not a note: a letter, # or b, an octave ("C5", "F#4", "Bb3"), or a MIDI number` : `fk/sound: ${n}`);
  // (a letter's semitones above C: its place in this string)
  return 12 * (+m[3]! + 1) + "C D EF G A B".indexOf(m[1]!) + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
};

let ctx: AudioContext | undefined;
/** When the last sound scheduled ends (the context's time), and the timer that suspends the context after it. */
let until = 0;
let idle: ReturnType<typeof setTimeout> | undefined;
/** The reader's motion setting, asked when first playing: the browser keeps its answer current. */
let reduce: MediaQueryList | undefined;
/** The scale's next note, and the chord being played (when it started, its root, its next note). */
let step = 0;
let chordAt = -1e9;
let root = 0;
let nth = 0;
/** The reader's first click or key, where the browser does not say it (navigator.userActivation): seen by fk/sound itself. */
let clicked = false;
let watching = false;
/** Each set's output, made with the context (its files fetched): the reader's first press makes them, before the sound it may ask for. */
const outputs: ((a: AudioContext) => unknown)[] = [];

/** Whether the setting lets sounds play. */
const on = () => {
  const s = soundSetting.peek();
  return s === "on" || (s === "system" && !(reduce ??= matchMedia("(prefers-reduced-motion: reduce)")).matches);
};

/** Whether a sound plays now: the setting, the reader's first click or key, a browser. */
const allowed = () => typeof window !== "undefined" && on() && (navigator.userActivation?.hasBeenActive ?? clicked);

/**
 * The reader's first press or key, on a page with sounds: the context made
 * and running, and the sets' files fetched, as the button goes down (the
 * click and its sound come after it: Howler does the same). The context
 * rests 30 s later if nothing has sounded.
 */
const press = () => {
  clicked = true;
  if (!on()) return;
  const a = (ctx ??= new AudioContext());
  for (const make of outputs) make(a);
  if (a.state !== "running") a.resume().catch(() => {});
  rest(a, a.currentTime);
};

/**
 * Runs `go` once the context is running: at once, or once it has resumed (made or suspended before), if that
 * takes less than 150 ms. A browser that resumes only in a click (Safari) leaves it suspended: the sound is
 * dropped, not played late with the others waiting, all at once on the next click.
 */
const running = (a: AudioContext, go: () => void) => {
  if (a.state === "running") return go();
  const asked = performance.now();
  a.resume().then(
    () => performance.now() - asked < 150 && go(),
    () => {},
  );
};

/**
 * Suspends the context once nothing has sounded for 30 s, as Howler does: running and silent it cost no
 * measurable CPU on a desktop (Edge), but resuming takes ~19 ms, which a click every few seconds would pay
 * each time with a shorter wait.
 */
const rest = (a: AudioContext, end: number) => {
  until = Math.max(until, end);
  // one timer, set again only when it fires early (not a clearTimeout and a setTimeout per sound)
  const wait = () => {
    const left = until + 30 - a.currentTime;
    if (left > 0) idle = setTimeout(wait, left * 1000);
    else {
      idle = undefined;
      void a.suspend();
    }
  };
  if (idle === undefined) wait();
};

/** The files decoded, by URL: each fetched once. */
const decoded = new Map<string, Promise<AudioBuffer | undefined>>();

/** A file's sound (mp3, ogg, wav…): fetched and decoded with the reader's first press or its set's first sound, then played at once, as many at a time as asked. */
export const file = (url: string): Play => {
  const load = (a: AudioContext) => {
    let b = decoded.get(url);
    if (b === undefined)
      decoded.set(
        url,
        (b = fetch(url)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${r.status}`))))
          .then((data) => a.decodeAudioData(data))
          .catch((e) => {
            console.warn(`fk/sound: ${url}`, e);
            return undefined;
          })),
      );
    return b;
  };
  const play: Play = (a, out, volume) =>
    load(a).then((buffer) => {
      if (buffer === undefined) return;
      const source = a.createBufferSource();
      const gain = a.createGain();
      source.buffer = buffer;
      gain.gain.value = volume;
      source.connect(gain).connect(out);
      source.start();
      return a.currentTime + buffer.duration;
    });
  play.load = load;
  return play;
};

/**
 * Names a UI's sounds; each is a function that plays it.
 *
 * ```ts
 * const ui = sounds({ send: { notes: "scale" }, done: { notes: ["E5", "A5"] }, click: file("/sounds/click.mp3") });
 * <button onClick={() => { ui.send(); like(); }}>Like</button>
 * ```
 */
export function sounds<const C extends Record<string, Cue>>(cues: C, options: SoundsOptions = {}): { readonly [K in keyof C]: (options?: PlayOptions) => void } {
  /** The set's output (its volume, and its echo), made with the reader's first press or its first sound. */
  let out: GainNode | undefined;
  // the reader's first press or key: the audio readied for the sound it may ask for (and seen where the browser does not say it)
  if (typeof window !== "undefined" && !watching) {
    watching = true;
    const first = () => {
      removeEventListener("pointerdown", first, true);
      removeEventListener("keydown", first, true);
      press();
    };
    for (const type of ["pointerdown", "keydown"]) addEventListener(type, first, true);
  }
  /** The key's semitones above C. */
  const tonic = options.key === undefined ? 0 : midi(options.key + "0") - 12;
  /** When each cue last played: the same within 60 ms is not played again (a burst of the same event). */
  const played: Record<string, number> = {};
  const output = (a: AudioContext) => {
    if (out === undefined) {
      out = a.createGain();
      out.gain.value = options.volume ?? 0.25;
      out.connect(a.destination);
      if (options.echo) {
        const delay = a.createDelay();
        const back = a.createGain();
        const wet = a.createGain();
        delay.delayTime.value = 0.11;
        back.gain.value = 0.22;
        wet.gain.value = 0.3;
        out.connect(delay).connect(back).connect(delay).connect(wet).connect(a.destination);
      }
      // its files fetched now, not each when it first plays
      for (const k in cues) (cues[k] as Play).load?.(a);
    }
    return out;
  };
  outputs.push(output);
  const set = {} as Record<string, (o?: PlayOptions) => void>;
  for (const key in cues) {
    const cue = cues[key] as Cue;
    /** The cue's notes, when it is made of notes. */
    const synth = typeof cue === "function" ? undefined : cue;
    if (process.env.NODE_ENV !== "production" && typeof cue === "string")
      throw new Error(`fk/sound: the cue "${key}" is a string: a file's sound is file(${JSON.stringify(cue)}), imported from fk/sound with sounds`);
    // notes written: read once, here (a wrong one throws as the set is made, not when it first plays)
    const written = typeof synth?.notes === "object" ? synth.notes.map(midi) : undefined;
    /** Its timbre of harmonics, made once with the context. */
    let timbre: PeriodicWave | undefined;
    set[key] = (o?: PlayOptions) => {
      if (!allowed()) return;
      const now = performance.now();
      const chord = synth?.notes === "chord";
      if (chord) {
        // the cues within 100 ms are one chord, of three notes at most (more would only be louder)
        if (now - chordAt > 100) {
          chordAt = now;
          root = PENTATONIC[step % 5]!;
          nth = 0;
        } else if (nth > 2) return;
      } else {
        // the same cue within 60 ms is a burst of one event: played once
        if (now - (played[key] ?? -1e9) < 60) return;
        played[key] = now;
      }
      const a = (ctx ??= new AudioContext());
      const to = output(a);
      const volume = o?.volume ?? 1;
      if (typeof cue === "function") {
        running(a, () => void Promise.resolve(cue(a, to, volume)).then((end) => end !== undefined && rest(a, end)));
        return;
      }
      const base = 12 * ((cue.octave ?? 5) + 1) + tonic;
      let notes: number[];
      if (chord) notes = [base + root + [0, 4, 7][nth++]!];
      else if (cue.notes === undefined || cue.notes === "scale") notes = [base + PENTATONIC[step++ % 5]!];
      else notes = written!;
      const length = cue.length ?? 0.1;
      const gap = cue.gap ?? 0.07;
      const peak = (cue.volume ?? 1) * volume;
      running(a, () => {
        const t = a.currentTime;
        for (let i = 0; i < notes.length; i++) {
          const at = t + i * gap;
          const osc = a.createOscillator();
          const gain = a.createGain();
          const wave = cue.wave ?? "sine";
          if (typeof wave === "string") osc.type = wave;
          // (the harmonics' amplitudes, their phases 0: the browser normalizes the wave's peak)
          else osc.setPeriodicWave((timbre ??= a.createPeriodicWave(new Float32Array([0, ...wave]), new Float32Array(wave.length + 1))));
          osc.frequency.value = 440 * 2 ** ((notes[i]! - 69) / 12);
          // a fast attack, then a decay to silence: a note, not a click (an attack as long as the note
          // would leave no time to decay, the note cut at its peak: at most 4/5 of it)
          gain.gain.setValueAtTime(0, at);
          gain.gain.linearRampToValueAtTime(peak, at + Math.min(cue.attack ?? 0.006, length * 0.8));
          gain.gain.exponentialRampToValueAtTime(1e-4, at + length);
          osc.connect(gain).connect(to);
          osc.start(at);
          osc.stop(at + length + 0.05);
        }
        rest(a, t + (notes.length - 1) * gap + length + 0.05);
      });
    };
  }
  return set as { readonly [K in keyof C]: (options?: PlayOptions) => void };
}
