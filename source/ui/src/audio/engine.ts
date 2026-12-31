// The one audio path every sound plugin shares. Until a sound plugin is switched on none of
// this exists, and YouTube Music plays straight to the speakers as usual.
import { media, onMedia } from '../player';

export interface Effect { input: AudioNode; output: AudioNode; stop?: () => void }

/** Order matters: tidy the level, shape the tone, then make it louder and protect against clipping. */
const ORDER = ['silence-skipper', 'normaliser', 'equaliser', 'bass-treble', 'compressor', 'mono', 'volume-booster', 'fades'] as const;
export type EffectId = (typeof ORDER)[number];

let ctx: AudioContext | null = null;
let source: MediaElementAudioSourceNode | null = null;
let element: HTMLVideoElement | null = null;
// The browser allows one source per player, for good.
const sources = new WeakMap<HTMLVideoElement, MediaElementAudioSourceNode>();
const effects = new Map<EffectId, Effect>();
const waiting = new Map<EffectId, (ctx: AudioContext) => Effect>();
let idle = 0;
let listeners = 0;
let listener: AnalyserNode | null = null;

function connect(): void {
  if (!source || !ctx) return;
  source.disconnect();
  let last: AudioNode = source;
  for (const id of ORDER) {
    const e = effects.get(id);
    if (!e) continue;
    e.output.disconnect();
    last.connect(e.input);
    last = e.output;
  }
  last.connect(ctx.destination);
  if (!listeners) return;
  listener ??= new AnalyserNode(ctx, { fftSize: 4096, smoothingTimeConstant: 0 });
  last.connect(listener);
}

function attach(v: HTMLVideoElement): void {
  // Sound from another site would come out silent, so leave such a player alone.
  if (!sources.has(v) && !v.currentSrc.startsWith('blob:')) return;
  ctx ??= new AudioContext({ latencyHint: 'playback' });
  if (element !== v) {
    source?.disconnect();
    let s = sources.get(v);
    if (!s) {
      s = ctx.createMediaElementSource(v);
      sources.set(v, s);
    }
    source = s;
    element = v;
  }
  for (const [id, build] of waiting) effects.set(id, build(ctx));
  waiting.clear();
  connect();
  void ctx.resume();
}

let listening = false;
function listen(): void {
  if (listening) return;
  listening = true;
  const always = new AbortController().signal;
  onMedia(['play', 'playing'], (v) => {
    clearTimeout(idle);
    if (waiting.size || (listeners && !element) || (element && element !== v)) attach(v);
    if (ctx?.state === 'suspended') void ctx.resume();
  }, always);
  // Audio processing uses a little CPU even in silence.
  onMedia(['pause'], () => {
    clearTimeout(idle);
    idle = window.setTimeout(() => { if (element?.paused) void ctx?.suspend(); }, 3000);
  }, always);
}

/** Adds an effect now, or as soon as music plays. Returns how to remove it. */
export function addEffect(id: EffectId, build: (ctx: AudioContext) => Effect): () => void {
  listen();
  waiting.set(id, build);
  const v = media();
  if (v && !v.paused) attach(v);
  return () => {
    waiting.delete(id);
    const e = effects.get(id);
    if (!e) return;
    effects.delete(id);
    connect();
    e.stop?.();
    e.output.disconnect();
  };
}

/** Lets visuals read the final sound without changing it. Gives null until music plays. */
export function tap(signal: AbortSignal): () => AnalyserNode | null {
  listen();
  listeners++;
  const v = media();
  if (v && !v.paused && !element) attach(v);
  else connect();
  signal.addEventListener('abort', () => {
    listeners--;
    connect();
  });
  return () => (element && !element.paused && ctx?.state === 'running' ? listener : null);
}

/** Changes a setting over a few milliseconds, so it doesn't click. */
export function glide(p: AudioParam, value: number): void {
  if (ctx) p.setTargetAtTime(value, ctx.currentTime, 0.02);
  else p.value = value;
}

export const fromDb = (db: number): number => 10 ** (db / 20);

/** Loudness now, as RMS from 0 to 1. */
export function loudness(a: AnalyserNode, buffer: Float32Array<ArrayBuffer>): number {
  a.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (const x of buffer) sum += x * x;
  return Math.sqrt(sum / buffer.length);
}
