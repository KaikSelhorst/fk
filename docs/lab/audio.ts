// The Lab's study of "Audio": /lab/audio (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "audio",
  title: "Audio",
  question:
    "A site gives its interface sound, as Effect's site does in its animated examples and these docs do in their " +
    "diagrams: short notes when something starts, succeeds, fails or is clicked, in tune with each other, quiet " +
    "unless the reader wants them. How does an fk app write that in a few lines, with no package, and pay nothing " +
    "when it plays no sound?",
  status: "built",
  chosen: "sound-cues",
  criteria: [{ key: "reach", label: "Reach", hint: "the jobs it serves: a UI's cues, a file's sound, a player" }],
  notes: [
    "What Effect's site does (its source, apps/web/src/features/visual-effect): a SoundManager over Tone.js " +
      "15.1.22, imported only once sound is on. One PolySynth per kind of cue (sine, triangle, sawtooth, each its " +
      "envelope) into a reverb and a volume; notes from a pentatonic scale (C D E G A), so any of them together " +
      "sound right; cues within 100 ms make a chord (root, +4, +7 semitones); the same cue within 60 ms dropped; " +
      "a preference of three, `system` (sound unless the reader asked for less motion), `on`, `off`, kept in " +
      "localStorage; nothing before the reader's first click (the browser would refuse). Its blog plays mp3 files " +
      "with an `<audio>` of its own. These docs' sound.ts (155 lines) is the same design, written on Web Audio.",
    "Measured, gzip minified: Tone.js as Effect's site uses it (PolySynth, Synth, Reverb, Distortion, Volume, " +
      "Frequency, the Transport) 63,642 B, fetched when sound is turned on; these docs' sound.ts 1,035 B; a " +
      "prototype of fk/sound (below: synthesized cues and files, the scale, the chord, the 60 ms, the three-way " +
      "preference, the first click) 979 B. Web Audio has every part Tone's synths give these cues: an oscillator, " +
      "a gain's envelope, a delay for space. Each fk option is a module of its own: 0 B for an app without it.",
    "The prototype, checked in Edge (its oscillators counted): nothing before the first click; a cue after it; " +
      "the same cue twice within 60 ms, one; three `chord` cues, the two within 100 ms G5 and B5, the third a new " +
      "chord; `[\"G4\", \"C4\"]` 392 and 262 Hz; `system` silent once the reader asks for less motion (found on " +
      "the way: read once in a memo, it kept playing; now read as the browser keeps it), `on` playing, `off` " +
      "silent.",
    "Latency, measured in Edge (a 200 ms WAV, 15 plays each, the file in the HTTP cache): `new Audio(url).play()` " +
      "on each click 10.8 ms until it plays; one `<audio>` rewound 0.4 ms, but a second click cuts the first; Web " +
      "Audio, decoded once, 0.1 ms for the call, and the output's own latency 50 ms on this machine for every way. " +
      "Mobile Safari is not measured yet.",
    "Found and fixed on the way (8995f79): `<audio volume={0.3}>`, `playbackRate`, `currentTime` were set as " +
      "attributes HTML does not have, and did nothing; they are properties now, typed, none written by the " +
      "server, 0 B gzip in the browser. A player is the platform's `<audio>`, whatever is chosen here.",
    "Built (the option chosen), after a review of the prototype: its volume was the whole page's (two sets set " +
      "each other's), each set has its own now; the setting starts `off` (Effect's `system` plays to readers who " +
      "did not ask: GUIDELINES' no surprises); a call takes a volume; files are `file(url)`, a cue of their own " +
      "(214 B gzip an app without files no longer carries), fetched with the set's first sound; any other sound is " +
      "a function of the context; a note's name is checked as the set is made. The audio is suspended after 30 s " +
      "of silence, as Howler does: measured in Edge, a running, silent context cost no CPU above the browser's own " +
      "noise (10–18% of a core either way), and resuming takes ~19 ms (7 runs, 18.0–23.0), which a click every few " +
      "seconds would pay with a 1 s wait. A call costs 0.03 ms (0.15 at CPU 4×). Found while building the demo: " +
      "the dedupe was per cue, so three packets landing within 60 ms on one `chord` cue made no chord (these docs " +
      "had it too); a chord cue is not deduped now, its notes three at most. 1.06 kB gzip with notes, 1.25 kB with " +
      "`file()`. These docs' sounds moved to it, the same 17 notes for the same 14 cues (Edge, each oscillator's " +
      "pitch and wave compared): their page +554 B gzip, the suspension, the set's own volume and the checks.",
    "Reviewed again for quality. Heard, not only counted: every docs cue rendered by an OfflineAudioContext in " +
      "Edge, none silent, none clicking (the largest step between two samples 0.34–1.03× a clean sine's of its " +
      "pitch: no jump), none clipping, all eleven together with the echo peaking at 0.21; their levels from " +
      "−48 dB (a link followed, the lightest) to −35 dB (a chord). Browsers not tested here, made safe: a context " +
      "resumed outside a click stays suspended in Safari, and the notes scheduled on its stopped clock would all " +
      "sound at the next click: a sound now waits for the context to run and is dropped if that takes 150 ms; " +
      "where navigator.userActivation is missing, fk/sound sees the first click or key itself instead of " +
      "assuming one. A `key` for a set (`{ key: \"D\" }`), so not every site sounds in C. The idle timer set " +
      "once, not cleared and set again by every sound. Measured against the others (bench/sound, Edge, CPU 4×, " +
      "the first sound asked 1 s after load, until it can be heard; a call until a task later): notes, fk/sound " +
      "1,187 B gzip, first sound 15.3 ms, a call 0.8 ms; Web Audio by hand 218 B, 15.3, 0.8; Tone.js 62,894 B, " +
      "40.2, 3.5. A file, fk/sound with file() 1,386 B, 17.4 ms, 0.8; Howler.js 10,151 B, 9.7, 0.9; use-sound " +
      "10,573 B, 9.3, 0.8. Howler is heard sooner the first time because it fetches its files as the page loads, " +
      "for every reader, sound on or not; fk/sound fetches a set's files with its first sound (no hidden network).",
    "A sound of the docs' own, no longer Effect's (a sine's pentatonic in C): timbres written as harmonics " +
      "(`wave: [1, 0, 0, 0.42, …]`, the platform's PeriodicWave, made once per cue) and an `attack`, +72 B gzip " +
      "(1.26 kB). The docs in F (fk's), wood (the 1st, 4th and 10th harmonics, a marimba's) for taps, glass (odd " +
      "harmonics fading) for what lands or turns on; the link's tap without the 10th, ~14 kHz in its octave. " +
      "Rendered offline in Edge: none clipping, all eleven together peaking at 0.30, from −51 dB (a link) to " +
      "−34 dB (a chord).",
    "Not fk's job: a music engine (sequencing, instruments: Tone.js is the tool), spatial audio for games, and " +
      "where the preference is kept (localStorage, a cookie, the account): `soundSetting` is a signal, the app saves it " +
      "in one effect.",
  ],
  frameworks: [
    {
      name: "Effect's site (Tone.js, with Effect services and atoms)",
      code: `const running = new Tone.PolySynth(Tone.Synth, {
  oscillator: { type: "sine" },
  envelope: { attack: 0.002, decay: 0.08, sustain: 0, release: 0.1 },
}).connect(reverb);
running.triggerAttackRelease(getNextNote(), "32n", Tone.now(), 0.25);`,
      complaints: [
        "~64 kB gzip of Tone.js for nine short cues, fetched when sound is turned on",
        "The scale, the chord window, the dedupe, the unlock and the preference: ~300 lines written for one site",
      ],
    },
    {
      name: "React (use-sound, over Howler.js)",
      code: `const [play] = useSound("/click.mp3", { volume: 0.5 });
<button onClick={() => play()}>Like</button>`,
      complaints: ["Files only, no synthesis; Howler's ~8 kB gzip", "No preference, no reduced motion: the app's"],
    },
    {
      name: "Svelte, Vue, Solid, Next.js, Nuxt, SvelteKit",
      code: `// nothing: Web Audio by hand, or a library`,
      complaints: ["Every site that wants this writes it again (these docs did)"],
    },
  ],
  options: [
    {
      id: "sound-cues",
      name: "fk/sound: a UI's cues, as presets over Web Audio",
      summary:
        "`sounds({ … })` names an app's cues, each synthesized (a wave, notes: the next of a pentatonic scale, a " +
        "note of the chord of those within 100 ms, or notes written) or a file; it gives a function per cue. " +
        "Played only when sound is on, after the reader's first click, not twice within 60 ms, nothing on the " +
        "server. `soundSetting` is the preference (`off` as it starts, `on`, `system`). As fk/animate is to Web Animations.",
      code: `import { file, sounds, soundSetting } from "fk/sound";

export const ui = sounds({
  send: { notes: "scale", octave: 5, length: 0.09 },
  arrive: { notes: "chord", wave: "triangle", length: 0.55 },
  reset: { notes: ["G4", "C4"], gap: 0.09 },
  done: file("/sounds/done.mp3"),
});

<button onClick={() => { ui.send(); like(); }}>Like</button>
<button onClick={() => (soundSetting.value = soundSetting.value === "on" ? "off" : "on")}>Sound</button>`,
      pros: [
        "What Effect's site and these docs each wrote in hundreds of lines, in an object of cues",
        "Measured: 1.26 kB gzip against Tone's 62.9 kB, as fast as Web Audio by hand; 0 B for an app without it",
        "A preset's options are data: typed, each cue's function named by its key",
      ],
      cons: [
        "Synthesized cues are a taste (soft notes and chords): an app wanting another sound writes Web Audio, or a file",
        "Off as it starts: an app gives the reader a toggle, and keeps their choice itself (the guide shows both)",
      ],
      cost: "measured: 1.26 kB gzip (1.46 kB with file()), only in apps that import it",
      scores: { dx: 5, performance: 5, size: 4, effort: 3, familiar: 3, reach: 4 },
      recommended: true,
    },
    {
      id: "files",
      name: "fk/sound: files only",
      summary: "`sound(url)`: a file fetched and decoded once, played at once and overlapping, after the first click; a volume and a mute.",
      code: `import { sound } from "fk/sound";
const click = sound("/sounds/click.mp3");
<button onClick={() => { click(); like(); }}>Like</button>`,
      pros: ["Smaller: 428 B gzip (prototype)", "Any sound a designer makes"],
      cons: ["No synthesis: Effect's and these docs' cues need files made for each", "A file per cue to fetch"],
      cost: "measured: 428 B gzip (prototype)",
      scores: { dx: 4, performance: 5, size: 5, effort: 4, familiar: 4, reach: 3 },
    },
    {
      id: "tone",
      name: "Tone.js, as Effect's site does",
      summary: "No fk API: the docs show Tone.js, imported when sound is turned on.",
      code: `const Tone = await import("tone");
await Tone.start();
const synth = new Tone.PolySynth(Tone.Synth).toDestination();
synth.triggerAttackRelease("C5", "32n");`,
      pros: ["A full music library: instruments, effects, sequencing"],
      cons: ["63,642 B gzip for a few cues", "The scale, the chord, the dedupe, the unlock, the preference still the app's"],
      cost: "measured: 63,642 B gzip, when sound is on",
      scores: { dx: 2, performance: 4, size: 1, effort: 5, familiar: 3, reach: 5 },
    },
    {
      id: "platform",
      name: "The platform and a guide",
      summary: "No new API: a Sound guide with Web Audio's patterns (these docs' sound.ts as the example) and `<audio>` for files.",
      code: `// copied from the guide: ~80 lines of AudioContext, oscillators and gains`,
      pros: ["0 B; nothing new to learn from fk"],
      cons: ["Every app copies and maintains the same 80 lines, their bugs too (the motion setting read once)"],
      cost: "0 B; the guide",
      scores: { dx: 2, performance: 5, size: 5, effort: 5, familiar: 4, reach: 3 },
    },
  ],
};
