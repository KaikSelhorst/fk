// The Lab's study of "Audio": /lab/audio (see index.ts for the list and its order).
import type { Feature } from "./types";

export const study: Feature = {
  slug: "audio",
  title: "Audio",
  question:
    "An app plays sound: a click's or a notification's (short, often, overlapping), a player's (a track, its " +
    "time and volume shown and changed), a game's. The platform has two APIs for it, `<audio>` and Web Audio. What " +
    "should fk add, if anything, so the obvious code plays at once, in every browser, and costs an app nothing " +
    "when it plays no sound?",
  status: "studying",
  criteria: [{ key: "reach", label: "Reach", hint: "the jobs it serves: a UI's sounds, a player, a game" }],
  notes: [
    "Where this comes from: these docs have their own sound module (docs/sound.ts, 155 lines, 1,035 B gzip " +
      "minified): notes synthesized with Web Audio (an oscillator and a gain each, a pentatonic scale, an echo), " +
      "for the diagrams' packets and the reader's clicks, off by default and the choice kept in localStorage. What " +
      "it had to solve is what any app playing sound solves: the AudioContext made on the first sound and resumed " +
      "(the browser starts it suspended), no sound before the reader has clicked on the page " +
      "(`navigator.userActivation.hasBeenActive`, else the browser refuses and warns), nothing on the server, the " +
      "same cue twice within 60 ms dropped, a master volume.",
    "Found first, a bug in fk today, whatever is chosen (tested in Edge, fk's compiler): on `<audio>` and " +
      "`<video>`, `muted`, `loop` and `srcObject` work, but `volume={0.3}`, `playbackRate={1.5}` and " +
      "`currentTime={2}` do nothing: fk sets an attribute (`volume=\"0.3\"`) where HTML has none, the element " +
      "stays at volume 1, rate 1, time 0, and nothing is said. GUIDELINES rule 2 (the platform's names) and \"no " +
      "surprises\": they must be set as properties, as `muted` and `srcObject` already are (`PROPERTIES` in " +
      "src/elements.ts), with `defaultPlaybackRate` and `preservesPitch`. `currentTime` is a seek, not a state: " +
      "set from a signal it seeks each time the signal changes, and playback does not write it back; the docs must " +
      "say so (read it with `onTimeUpdate`). Fixed since: set as properties, typed under those names, none written " +
      "by the server; 0 B gzip in the browser.",
    "Latency, measured in Edge (a 200 ms WAV, 15 plays each, the file in the HTTP cache): the obvious code, " +
      "`new Audio(url).play()` on each click, 10.8 ms until it plays; one `<audio>` rewound and played again, " +
      "0.4 ms, but a second click cuts the first (one element plays one sound at a time); Web Audio, the file " +
      "decoded once and a buffer source started, 0.1 ms for the call, and the output's own latency " +
      "(`baseLatency + outputLatency`) 50 ms on this machine, the same for every way. On a desktop the difference " +
      "is small; mobile Safari, where `<audio>` is known to be slower and to need a tap per element, is not " +
      "measured yet: to measure before deciding.",
    "Sizes, gzip: a prototype of `fk/sound` (below: a file fetched and decoded once, played at once and " +
      "overlapping, the context made and resumed on the first sound, nothing before a click or on the server, a " +
      "volume and a mute as signals) 428 B; these docs' synthesizer 1,035 B; Howler.js's core 7,939 B (with its " +
      "spatial plugin 9,702 B), which React's use-sound wraps; Tone.js 79,360 B (a music framework: another job). " +
      "Each fk option is a module of its own: 0 B for an app that does not import it.",
    "Not fk's job, whichever option: a music engine (synthesizers, sequencing, effects: Tone.js), spatial audio " +
      "for games (Web Audio's PannerNode, as it is), and a preference's storage (the docs keep theirs in " +
      "localStorage; an app may keep it in a cookie or its account).",
  ],
  frameworks: [
    {
      name: "Svelte (media bindings)",
      code: `<audio src={url} bind:paused bind:currentTime bind:duration bind:volume />
<button onclick={() => (paused = !paused)}>{paused ? "Play" : "Pause"}</button>`,
      complaints: [
        "Only for <audio>/<video>: a UI's short sounds are still Web Audio by hand, or a library",
        "bind:currentTime both seeks and follows playback: writing it while it plays fights the browser",
      ],
    },
    {
      name: "React (use-sound, over Howler.js)",
      code: `import useSound from "use-sound";
const [play] = useSound("/click.mp3", { volume: 0.5 });
<button onClick={() => play()}>Like</button>`,
      complaints: [
        "Howler's ~8 kB gzip for what Web Audio does natively",
        "<video muted> long rendered without its property (facebook/react#10389); volume is a ref's job",
      ],
    },
    {
      name: "Vue, Solid, SvelteKit, Next.js, Nuxt",
      code: `// nothing of their own: the element's properties, a ref, Web Audio or a library
const el = ref<HTMLAudioElement>(); el.value!.volume = 0.5;`,
      complaints: ["Every app writes again the context's resume, the click it waits for, the decoding once"],
    },
  ],
  options: [
    {
      id: "platform",
      name: "The platform, made right, and a guide",
      summary:
        "No new API: `<audio>` and `<video>`'s properties set as properties in JSX (the bug above), and a Sound " +
        "guide with the patterns: a player from `<audio>` and its events, a UI's short sounds with Web Audio " +
        "(decoded once, played on a click), a mute kept by the app.",
      code: `const volume = signal(0.8), time = signal(0);
<audio src="/track.mp3" controls volume={volume.value} onTimeUpdate={(e) => (time.value = e.currentTarget.currentTime)} />
<input type="range" min="0" max="1" step="0.01" value={volume.value} onInput={(e) => (volume.value = +e.currentTarget.value)} />`,
      pros: [
        "Rule 2: the platform's API, with its names; nothing to learn from fk",
        "The bug fixed serves every app with a player, whatever else is chosen",
      ],
      cons: ["A UI's short sounds stay ~20 lines of Web Audio an app copies from the guide"],
      cost: "a few bytes in the runtime (the properties' names); the guide",
      scores: { dx: 3, performance: 5, size: 5, effort: 5, familiar: 5, reach: 3 },
      recommended: true,
    },
    {
      id: "sound",
      name: "fk/sound: a sound to play",
      summary:
        "A module for a UI's short sounds: `sound(url)` gives a function that plays it, fetched and decoded the " +
        "first time (or on `.load()`), at once and overlapping after; nothing before the reader's first click nor " +
        "on the server; `volume` and `muted` signals for every sound. A player stays `<audio>`.",
      code: `import { sound, muted } from "fk/sound";
const click = sound("/sounds/click.mp3", { volume: 0.5 });
<button onClick={() => { click(); like(); }}>Like</button>
<button onClick={() => (muted.value = !muted.value)}>{muted.value ? "Sound off" : "Sound on"}</button>`,
      pros: [
        "What every app writes again (the resume, the click, the decoding once, the overlap), done once and right",
        "Measured 428 B gzip against Howler's 7,939; 0 B for an app that does not import it",
      ],
      cons: [
        "A second way beside `new Audio(url).play()`: the docs must say which job each does (rule 1's test)",
        "Its gain on a desktop is ~10 ms; its case rests on mobile Safari, not measured yet",
      ],
      cost: "measured: 428 B gzip (prototype), only in apps that import it",
      scores: { dx: 5, performance: 5, size: 4, effort: 4, familiar: 4, reach: 3 },
    },
    {
      id: "media-signals",
      name: "A media element's state as signals",
      summary:
        "`media(el)` (or a ref) gives `paused`, `currentTime`, `duration`, `volume` as signals, kept by the " +
        "element's events, and writing one sets the element: Svelte's bindings, as a function.",
      code: `import { media } from "fk/media";
let player!: HTMLAudioElement;
const m = media(() => player);
<audio ref={player} src="/track.mp3" />
<button onClick={() => (m.paused.value = !m.paused.value)}>{m.paused.value ? "Play" : "Pause"}</button>
<progress value={m.currentTime.value} max={m.duration.value} />`,
      pros: ["A player's UI without listening to six events by hand"],
      cons: [
        "A second way to read what events already give (`onTimeUpdate`, `onPause`): rule 1",
        "Two-way state on a seek (currentTime) fights playback, as Svelte's users find",
      ],
      cost: "estimated: ~300 B gzip, only in apps that import it",
      scores: { dx: 4, performance: 4, size: 4, effort: 3, familiar: 3, reach: 2 },
    },
    {
      id: "synth",
      name: "These docs' synthesizer, published",
      summary: "`note(pitch, length)` and cues as the docs have them: sounds made in code, no file.",
      code: `import { note } from "fk/sound";
note(72, { length: 0.1, type: "sine" });`,
      pros: ["No file to fetch; already written and used here"],
      cons: ["A narrow taste of sound (beeps and chords): few apps want it", "Not a platform API: fk's own vocabulary"],
      cost: "measured: 1,035 B gzip as the docs have it",
      scores: { dx: 3, performance: 5, size: 3, effort: 4, familiar: 2, reach: 1 },
    },
  ],
};
