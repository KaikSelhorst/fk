// The harness each app fills: play() makes the cue's sound (a note of a scale, or a short file).
export interface SoundApp {
  play(): void;
}
export const set = (app: SoundApp) => ((window as any).app = app);
