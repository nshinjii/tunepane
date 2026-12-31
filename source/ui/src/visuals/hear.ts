// Turns the music that's really playing into numbers to draw.
import { tap } from '../audio/engine';

export const BANDS = 64;

export interface Sound {
  /** Low notes to high notes, 0 to 1. */
  bands: Float32Array;
  /** The sound wave itself, -1 to 1. */
  wave: Float32Array;
  /** How strong the bass is, 0 to 1. */
  bass: number;
  /** Nothing to draw: the music is paused and everything has settled. */
  still: boolean;
}

/** Listens until `signal` is aborted. Call the result once per frame. */
export function hear(signal: AbortSignal): (seconds: number, smooth?: number) => Sound {
  const listen = tap(signal);
  const sound: Sound = { bands: new Float32Array(BANDS), wave: new Float32Array(1024), bass: 0, still: true };
  let decibels = new Float32Array(0);
  let time = new Float32Array(0);
  let peak = 0;
  return (seconds, smooth = 0.6) => {
    const a = listen();
    let max = 0;
    if (a) {
      if (decibels.length !== a.frequencyBinCount) {
        decibels = new Float32Array(a.frequencyBinCount);
        time = new Float32Array(a.fftSize);
      }
      a.getFloatTimeDomainData(time);
      for (const x of time) max = Math.max(max, Math.abs(x));
      a.getFloatFrequencyData(decibels);
    }
    // Measured against recent loudness, so a low volume setting still fills the screen.
    peak = Math.max(max, peak * 0.4 ** seconds);
    const playing = max > 0.0005;
    const lift = -20 * Math.log10(Math.max(peak, 0.01));
    const fall = seconds * (6 - 5.2 * smooth);
    let any = 0;
    const width = a ? a.context.sampleRate / a.fftSize : 1;
    for (let i = 0; i < BANDS; i++) {
      let target = 0;
      if (playing) {
        // 40 Hz to 14 kHz, evenly spaced to the ear.
        const from = 40 * 350 ** (i / BANDS) / width;
        const to = Math.max(from + 1, 40 * 350 ** ((i + 1) / BANDS) / width);
        let loud = -200;
        for (let k = Math.floor(from); k < to && k < decibels.length; k++) loud = Math.max(loud, decibels[k]!);
        // High notes are naturally quieter, so they get a little help.
        target = Math.min(1, Math.max(0, (loud + lift + 64 + 16 * (i / BANDS)) / 56));
      }
      const v = sound.bands[i]!;
      sound.bands[i] = target > v ? v + (target - v) * (1 - 0.7 * smooth) : Math.max(target, v - fall);
      any = Math.max(any, sound.bands[i]!);
    }
    const step = time.length / sound.wave.length;
    for (let i = 0; i < sound.wave.length; i++) {
      const want = playing ? time[Math.floor(i * step)]! / Math.max(peak, 0.01) : 0;
      sound.wave[i] = playing ? want : sound.wave[i]! * 0.85;
    }
    sound.bass = (sound.bands[0]! + sound.bands[1]! + sound.bands[2]! + sound.bands[3]! + sound.bands[4]! + sound.bands[5]!) / 6;
    sound.still = !playing && any < 0.004;
    return sound;
  };
}
