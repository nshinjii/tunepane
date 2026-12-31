import { addEffect, fromDb, glide, loudness } from '../audio/engine';
import { media } from '../player';
import type { Plugin, PluginContext } from './types';

const common = {
  category: 'Sound' as const, compatibility: 'All songs and videos', permissions: ['Process sound'],
};

/** For effects that only need their settings set again when an option changes. */
type Tune = (ctx: PluginContext) => void;
const tunes = new Map<string, Tune>();
const retune = (id: string) => (ctx: PluginContext): void => tunes.get(id)?.(ctx);

export const BANDS_10 = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const BANDS_31 = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];

const PRESETS: { label: string; gains: number[] }[] = [
  { label: 'Flat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { label: 'Bass', gains: [7, 6, 5, 3, 1, 0, 0, 0, 0, 0] },
  { label: 'Vocals', gains: [-3, -2, -1, 1, 3, 4, 4, 2, 0, -1] },
  { label: 'Treble', gains: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6] },
  { label: 'Rock', gains: [5, 4, 2, 0, -1, -1, 1, 3, 4, 4] },
  { label: 'Electronic', gains: [6, 5, 2, 0, -2, 1, 1, 2, 5, 5] },
  { label: 'Quiet listening', gains: [6, 5, 3, 1, 0, 0, 0, 2, 4, 5] },
];

export function parseBands(text: string, count: number): number[] {
  const n = text.split(',').map(Number);
  return Array.from({ length: count }, (_, i) => (Number.isFinite(n[i]) ? Math.max(-12, Math.min(12, n[i]!)) : 0));
}

export const equaliser: Plugin = {
  ...common,
  id: 'equaliser',
  name: 'Equaliser',
  description: 'Shape the sound with 10 or 31 bands.',
  resources: 'Low',
  options: [
    { key: 'size', label: 'Bands', type: 'select', default: '10', choices: [{ value: '10', label: '10 bands' }, { value: '31', label: '31 bands' }] },
    { key: 'gains10', label: 'Levels', type: 'bands', bands: BANDS_10, presets: PRESETS, default: '', when: { key: 'size', is: '10' } },
    { key: 'gains31', label: 'Levels', type: 'bands', bands: BANDS_31, presets: PRESETS, default: '', when: { key: 'size', is: '31' } },
    { key: 'safe', label: 'Prevent distortion', type: 'toggle', default: true },
  ],
  start(ctx) {
    let size = '';
    let remove = () => {};
    const tune: Tune = (c) => {
      const wanted = c.option<string>('size');
      const bands = wanted === '31' ? BANDS_31 : BANDS_10;
      const gains = parseBands(c.option<string>(`gains${wanted}`), bands.length);
      if (wanted !== size) {
        size = wanted;
        remove();
        remove = addEffect('equaliser', (audio) => {
          const pre = audio.createGain();
          const filters = bands.map((f, i) => new BiquadFilterNode(audio, {
            type: 'peaking', frequency: Math.min(f, audio.sampleRate / 2 - 1), Q: wanted === '31' ? 4.3 : 1.4, gain: gains[i],
          }));
          const last = filters.reduce<AudioNode>((a, b) => a.connect(b), pre);
          set = (g, safe) => {
            filters.forEach((x, i) => glide(x.gain, g[i]!));
            glide(pre.gain, safe ? fromDb(-Math.max(0, ...g)) : 1);
          };
          const now = parseBands(ctx.option<string>(`gains${wanted}`), bands.length);
          set(now, ctx.option<boolean>('safe'));
          return { input: pre, output: last };
        });
      }
      set(gains, c.option<boolean>('safe'));
    };
    let set: (gains: number[], safe: boolean) => void = () => {};
    tunes.set('equaliser', tune);
    tune(ctx);
    return () => { tunes.delete('equaliser'); remove(); };
  },
  update: retune('equaliser'),
};

/** Most effects: some nodes, and a function that sets them from the options. */
function effect(
  info: Pick<Plugin, 'name' | 'description' | 'resources' | 'options'> & { id: Exclude<Parameters<typeof addEffect>[0], 'equaliser'> },
  build: (audio: AudioContext, ctx: PluginContext) => { input: AudioNode; output: AudioNode; set?: () => void; stop?: () => void },
): Plugin {
  return {
    ...common,
    ...info,
    start(ctx) {
      const remove = addEffect(info.id, (audio) => {
        const made = build(audio, ctx);
        made.set?.();
        if (made.set) tunes.set(info.id, made.set);
        return made;
      });
      return () => { tunes.delete(info.id); remove(); };
    },
    update: retune(info.id),
  };
}

export const bassTreble = effect({
  id: 'bass-treble',
  name: 'Bass and Treble',
  description: 'Two simple dials, without a full equaliser.',
  resources: 'Very low',
  options: [
    { key: 'bass', label: 'Bass', type: 'range', min: -12, max: 12, step: 1, default: 5, unit: ' dB' },
    { key: 'treble', label: 'Treble', type: 'range', min: -12, max: 12, step: 1, default: 0, unit: ' dB' },
  ],
}, (audio, ctx) => {
  const input = audio.createGain();
  const low = new BiquadFilterNode(audio, { type: 'lowshelf', frequency: 110 });
  const high = new BiquadFilterNode(audio, { type: 'highshelf', frequency: 6000 });
  input.connect(low).connect(high);
  return {
    input,
    output: high,
    set() {
      const [bass, treble] = [ctx.option<number>('bass'), ctx.option<number>('treble')];
      glide(low.gain, bass);
      glide(high.gain, treble);
      glide(input.gain, fromDb(-Math.max(0, bass, treble) / 2)); // Leaves room for the boost.
    },
  };
});

/** The browser's compressor also turns the sound up by this many dB, by its specification. */
const addedGain = (threshold: number, ratio: number) => -0.6 * threshold * (1 - 1 / ratio);

export const compressor = effect({
  id: 'compressor',
  name: 'Compressor',
  description: 'Evens out loud and quiet parts. Good at night or on small speakers.',
  resources: 'Very low',
  options: [{
    key: 'strength', label: 'Strength', type: 'select', default: 'medium',
    choices: [{ value: 'light', label: 'Light' }, { value: 'medium', label: 'Medium' }, { value: 'strong', label: 'Strong' }],
  }],
}, (audio, ctx) => {
  const c = new DynamicsCompressorNode(audio, { attack: 0.005, release: 0.25, knee: 24 });
  const level = audio.createGain();
  c.connect(level);
  return {
    input: c,
    output: level,
    set() {
      const [threshold, ratio] = ({ light: [-18, 2], medium: [-28, 4], strong: [-40, 10] } as Record<string, [number, number]>)[ctx.option<string>('strength')] ?? [-28, 4];
      glide(c.threshold, threshold);
      glide(c.ratio, ratio);
      // Keep about half of it: quiet parts come up without sudden peaks crackling.
      glide(level.gain, fromDb(-addedGain(threshold, ratio) / 2));
    },
  };
});

export const volumeBooster = effect({
  id: 'volume-booster',
  name: 'Volume Booster',
  description: 'Goes past 100%. High levels can harm your hearing and small speakers, so turn it up slowly.',
  resources: 'Very low',
  options: [{ key: 'level', label: 'Volume', type: 'range', min: 100, max: 300, step: 5, default: 130, unit: '%' }],
}, (audio, ctx) => {
  const gain = audio.createGain();
  // Catches peaks that would otherwise crackle.
  const limit = new DynamicsCompressorNode(audio, { threshold: -3, knee: 0, ratio: 20, attack: 0.002, release: 0.1 });
  gain.connect(limit);
  return { input: gain, output: limit, set: () => glide(gain.gain, (ctx.option<number>('level') / 100) * fromDb(-addedGain(-3, 20))) };
});

export const mono = effect({
  id: 'mono',
  name: 'Mono Sound',
  description: 'Plays the same sound in both ears. Useful with one earphone or hearing loss on one side.',
  resources: 'None',
  options: [],
}, (audio) => {
  const g = new GainNode(audio, { channelCount: 1, channelCountMode: 'explicit' });
  return { input: g, output: g };
});

const TARGET = 0.12; // About -18 dB.

export const normaliser = effect({
  id: 'normaliser',
  name: 'Volume Normaliser',
  description: 'Keeps songs at a similar loudness by slowly adjusting the level.',
  resources: 'Very low',
  options: [],
}, (audio) => {
  const input = audio.createGain();
  const gain = audio.createGain();
  const meter = new AnalyserNode(audio, { fftSize: 4096 });
  input.connect(meter);
  input.connect(gain);
  const buffer = new Float32Array(meter.fftSize);
  let average = 0;
  const timer = setInterval(() => {
    if (audio.state !== 'running') return;
    const now = loudness(meter, buffer);
    if (now < 0.005) return; // Silence says nothing about the song.
    average = average ? average * 0.92 + now * 0.08 : now;
    gain.gain.setTargetAtTime(Math.min(2.5, Math.max(0.25, TARGET / average)), audio.currentTime, 1.5);
  }, 400);
  return { input, output: gain, stop: () => { clearInterval(timer); input.disconnect(); } };
});

export const fades = effect({
  id: 'fades',
  name: 'Smooth Fades',
  description: 'Fades each song in and out. Songs don’t overlap, so this isn’t a full crossfade.',
  resources: 'Very low',
  options: [{ key: 'seconds', label: 'Length', type: 'range', min: 1, max: 8, step: 1, default: 3, unit: ' s' }],
}, (audio, ctx) => {
  const g = audio.createGain();
  const timer = setInterval(() => {
    const v = media();
    if (!v || v.paused || !Number.isFinite(v.duration)) return;
    const s = ctx.option<number>('seconds');
    const level = v.duration < s * 4 ? 1 : Math.min(1, (v.currentTime + 0.3) / s, Math.max(0, v.duration - v.currentTime) / s);
    g.gain.setTargetAtTime(level, audio.currentTime, 0.12);
  }, 200);
  return { input: g, output: g, stop: () => clearInterval(timer) };
});

export const silenceSkipper: Plugin = {
  ...common,
  id: 'silence-skipper',
  name: 'Silence Skipper',
  description: 'Jumps over silent gaps, such as long endings before hidden tracks.',
  resources: 'Very low',
  permissions: ['Process sound', 'Control playback'],
  options: [{ key: 'after', label: 'Skip after', type: 'range', min: 1, max: 10, step: 1, default: 2, unit: ' s' }],
  start(ctx) {
    return addEffect('silence-skipper', (audio) => {
      const input = audio.createGain();
      const meter = new AnalyserNode(audio, { fftSize: 2048 });
      input.connect(meter);
      const buffer = new Float32Array(meter.fftSize);
      let since = 0;
      const timer = setInterval(() => {
        const v = media();
        if (!v || v.paused || v.muted || v.volume === 0 || v.seeking || v.readyState < 3 || audio.state !== 'running' || loudness(meter, buffer) > 0.0008) {
          since = 0;
          return;
        }
        since ||= v.currentTime;
        if (v.currentTime - since < ctx.option<number>('after')) return;
        if (v.currentTime + 2 < v.duration) v.currentTime += 1.5;
      }, 250);
      return { input, output: input, stop: () => { clearInterval(timer); input.disconnect(); } };
    });
  },
};

export const SOUND: readonly Plugin[] = [equaliser, bassTreble, volumeBooster, normaliser, compressor, fades, silenceSkipper, mono];
