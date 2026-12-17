// /docs/sound: the Sound guide (see docs/guides.ts for the list and its order).
import { prerender } from "fk/routes";
import { Code } from "../../code";
import { SoundDemo } from "../../pages/diagrams";
import { GuidePage } from "../../pages/guide";

// a static file at the build (fk build, and --static for a static host)
export const paths = prerender();

/** What a search result shows under the title (<meta name="description">), and /llms.txt beside its link. */
export const description = "fk/sound gives an interface sound cues as notes of one scale, named once as data, each played by a function.";

export default () => <GuidePage slug="sound" description={description} Page={Sound} />;

const Sound = () => (
  <>
    <h1>Sound</h1>
    <p class="lead">
      An interface can answer with sound: a soft note when something starts, a chord when it lands, a low one when it fails.{" "}
      <code>fk/sound</code> names an app's cues once, as data, and gives a function for each. They are notes of one scale, so any of them
      together sound right; nothing plays until the reader turns sound on.
    </p>
    <Code title="lib/sounds.ts">{`
      import { sounds } from "fk/sound";

      export const ui = sounds(
        {
          like: { notes: "scale", length: 0.09 },
          land: { notes: "chord", octave: 4, wave: "triangle", length: 0.55 },
          reset: { notes: ["G4", "C4"], gap: 0.09, length: 0.18 },
          failed: { notes: ["C3"], wave: "sawtooth", length: 0.3, volume: 0.5 },
        },
        { echo: true },
      );
    `}</Code>
    <Code title="components/like.tsx">{`
      import { ui } from "../lib/sounds";

      export const Like = () => (
        <button onClick={() => { ui.like(); like(); }}>Like</button>
      );
    `}</Code>
    <SoundDemo />

    <h2>A cue's notes</h2>
    <ul class="points">
      <li>
        <b><code>"scale"</code></b> (the default): the next note of a pentatonic scale (C D E G A) each time a cue of it plays: a run of
        clicks walks up it.
      </li>
      <li>
        <b><code>"chord"</code></b>: the cues played within 100 ms are one chord, its root, its third and its fifth: three packets landing
        together sound as one. A fourth within them is not played.
      </li>
      <li>
        <b>Notes written</b>, one after the other, <code>gap</code> seconds apart: names with their octave (<code>"C5"</code>,{" "}
        <code>"F#4"</code>, <code>"Bb3"</code>) or MIDI numbers (60 is C4). A name that is not one is an error as the set is made.
      </li>
    </ul>
    <p>
      Each cue takes a <code>wave</code> (<code>"sine"</code>, <code>"triangle"</code>, <code>"square"</code>, <code>"sawtooth"</code>, or
      a timbre of its own, below), an <code>attack</code> and a <code>length</code> in seconds (the attack at most 4/5 of the length), an <code>octave</code> for <code>"scale"</code> and <code>"chord"</code>, and a{" "}
      <code>volume</code>; the set, a <code>volume</code> of its own, an <code>echo</code>, and a <code>key</code> for its scale and
      chords (<code>"C"</code> by default: <code>{'{ key: "D" }'}</code>, <code>"F#"</code>, <code>"Bb"</code>); a call, a{" "}
      <code>volume</code> against them: <code>{"ui.like({ volume: 0.5 })"}</code>. The same cue twice within 60 ms (a burst of one
      event) plays once.
    </p>

    <h2>A timbre of your own</h2>
    <p>
      A <code>wave</code> written as harmonics is a timbre: the amplitude of the note itself, then of each multiple of its pitch. These
      docs' sounds are two: wood, the note with its 4th and 10th harmonics (a marimba's), for taps; glass, odd harmonics fading (hollow),
      for what lands. A longer <code>attack</code> softens a note's start.
    </p>
    <Code title="lib/sounds.ts">{`
      import { sounds } from "fk/sound";

      const wood = [1, 0, 0, 0.42, 0, 0, 0, 0, 0, 0.1];
      const glass = [1, 0, 0.2, 0, 0.07, 0, 0.03];

      export const ui = sounds(
        {
          send: { notes: "scale", wave: wood, length: 0.13 },
          arrive: { notes: "chord", octave: 4, wave: glass, attack: 0.012, length: 0.9 },
          on: { notes: ["F4", "C5", "F5"], wave: glass, gap: 0.06, length: 0.4 },
        },
        { echo: true, key: "F" },
      );
    `}</Code>

    <h2>The reader's setting</h2>
    <p>
      <code>soundSetting</code> is a signal: <code>"off"</code> (as it starts), <code>"on"</code>, or <code>"system"</code>, on unless the
      reader asked their system for less motion. A toggle sets it; keeping it is the app's, here in <code>localStorage</code>, read once
      the page is in the browser so the server's page and the first render agree.
    </p>
    <Code title="components/sound-toggle.tsx">{`
      import { onMount } from "fk";
      import { soundSetting } from "fk/sound";

      export const SoundToggle = () => {
        onMount(() => {
          if (localStorage.getItem("sound") === "on") soundSetting.value = "on";
        });
        const toggle = () => {
          soundSetting.value = soundSetting.value === "on" ? "off" : "on";
          localStorage.setItem("sound", soundSetting.value);
        };
        return (
          <button aria-pressed={soundSetting.value === "on"} onClick={toggle}>
            {soundSetting.value === "on" ? "Sound on" : "Sound off"}
          </button>
        );
      };
    `}</Code>
    <ul class="points">
      <li>
        <b>Not before the reader's first click or key</b> on the page: the browser would refuse to play, and warn. A cue called before is
        silent. That first press (the button going down, before its click) readies the audio, the setting on: the context made and
        running, the sets' files fetched, so the sound the click asks for starts at once (a file's 0.3 ms, Howler's 10 ms; measured in
        Edge, CPU 4×). Where the browser does not say whether the reader has clicked, <code>fk/sound</code> sees the first click or key
        itself.
      </li>
      <li>
        <b>Nothing on the server</b>: a cue called while a page renders does nothing.
      </li>
      <li>
        <b>The audio is suspended after 30 s of silence</b>, as Howler does, and runs again with the next sound, ~19 ms later (measured in
        Edge): a phone's audio output is not kept open by a tab left alone. A browser that runs it again only in a click (Safari) drops a
        sound asked for outside one, rather than playing it late with the next.
      </li>
    </ul>

    <h2>Files</h2>
    <p>
      A sound a designer made is <code>file(url)</code>: fetched and decoded with the reader's first press, or its set's first sound (not each when it first plays),
      then played at once, as many at a time as asked. A file that cannot be fetched is said once in the console.
    </p>
    <Code title="lib/sounds.ts">{`
      import { file, sounds } from "fk/sound";

      export const ui = sounds({
        like: { notes: "scale" },
        sent: file("/sounds/sent.mp3"),
      });
    `}</Code>

    <h2>A sound of your own</h2>
    <p>
      Any other sound is a function of the Web Audio context: it connects to the set's output (its volume, its echo), uses the call's volume,
      and gives when it ends, so the audio stays running until then.
    </p>
    <Code title="lib/sounds.ts">{`
      import { sounds } from "fk/sound";

      export const ui = sounds({
        // a falling tone, from 880 Hz to 220 in a quarter second
        drop: (audio, out, volume) => {
          const t = audio.currentTime;
          const osc = audio.createOscillator();
          const gain = audio.createGain();
          osc.frequency.setValueAtTime(880, t);
          osc.frequency.exponentialRampToValueAtTime(220, t + 0.25);
          gain.gain.setValueAtTime(0.3 * volume, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
          osc.connect(gain).connect(out);
          osc.start(t);
          osc.stop(t + 0.25);
          return t + 0.25;
        },
      });
    `}</Code>

    <h2>A player</h2>
    <p>
      A track with its controls is the platform's <code>&lt;audio&gt;</code>. fk sets its properties as properties, live:{" "}
      <code>volume</code>, <code>playbackRate</code>, <code>currentTime</code> (a seek), <code>muted</code>.
    </p>
    <Code title="components/player.tsx">{`
      const volume = signal(0.8);
      const time = signal(0);

      <audio src="/track.mp3" controls volume={volume.value}
             onTimeUpdate={(e) => (time.value = e.currentTarget.currentTime)} />
      <input type="range" min="0" max="1" step="0.01" value={volume.value}
             onInput={(e) => (volume.value = +e.currentTarget.value)} />
    `}</Code>
    <p class="note">
      1.26 kB gzip for an app with <code>fk/sound</code>'s notes, 1.46 kB with <code>file()</code>; nothing for one without it. Effect's site
      makes the same cues with Tone.js, 62.9 kB gzip; Howler.js, files only, 10.2 kB (see the <a href="/benchmarks#sound">benchmarks</a>).
    </p>
  </>
);
