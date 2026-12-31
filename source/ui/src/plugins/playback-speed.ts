import { media, onMedia } from '../player';
import type { Plugin } from './types';

export const playbackSpeed: Plugin = {
  id: 'playback-speed',
  name: 'Playback Speed',
  category: 'Playback',
  description: 'Play music slower or faster.',
  compatibility: 'All songs and videos',
  resources: 'None',
  permissions: ['Control playback'],
  options: [
    { key: 'speed', label: 'Speed', type: 'range', min: 0.5, max: 2, step: 0.05, default: 1, unit: '×' },
    { key: 'keepPitch', label: 'Keep the original pitch', type: 'toggle', default: true },
  ],
  start(ctx) {
    const apply = (v: HTMLVideoElement) => {
      const speed = ctx.option<number>('speed');
      v.preservesPitch = ctx.option<boolean>('keepPitch');
      if (v.playbackRate !== speed) v.playbackRate = speed;
    };
    const now = media();
    if (now) apply(now);
    // The player resets the speed on each new song.
    onMedia(['loadeddata', 'playing', 'ratechange'], apply, ctx.signal);
    return () => {
      const v = media();
      if (v) { v.playbackRate = 1; v.preservesPitch = true; }
    };
  },
};
