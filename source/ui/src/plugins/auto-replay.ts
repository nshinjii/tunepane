import { media, onMedia } from '../player';
import type { Plugin } from './types';

export const autoReplay: Plugin = {
  id: 'auto-replay',
  name: 'Auto Replay',
  category: 'Playback',
  description: 'Repeats the current song until you switch this off.',
  compatibility: 'All songs and videos',
  resources: 'None',
  permissions: ['Control playback'],
  options: [],
  start(ctx) {
    const apply = (v: HTMLVideoElement) => { v.loop = true; };
    const now = media();
    if (now) apply(now);
    onMedia(['loadeddata', 'playing'], apply, ctx.signal);
    return () => {
      const v = media();
      if (v) v.loop = false;
    };
  },
};
