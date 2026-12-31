import { media, onMedia } from '../player';
import type { Plugin } from './types';

export const sleepTimer: Plugin = {
  id: 'sleep-timer',
  name: 'Sleep Timer',
  category: 'Playback',
  description: 'Pauses the music after a while. Switch it on to start the countdown.',
  compatibility: 'All songs and videos',
  resources: 'None',
  thisSessionOnly: true,
  permissions: ['Control playback'],
  options: [
    { key: 'minutes', label: 'Pause after', type: 'range', min: 5, max: 180, step: 5, default: 30, unit: ' min' },
    { key: 'finishSong', label: 'Let the current song finish', type: 'toggle', default: true },
  ],
  start(ctx) {
    const minutes = ctx.option<number>('minutes');
    const at = new Date(Date.now() + minutes * 60_000);
    ctx.status(`Pauses at ${at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
    const pause = () => {
      media()?.pause();
      ctx.status('Finished. Switch off and on to start again.');
    };
    const timer = setTimeout(() => {
      const v = media();
      if (!ctx.option<boolean>('finishSong') || !v || v.paused) return pause();
      ctx.status('Pausing when this song ends');
      let done = false;
      // The next song reuses the same player, so stop it the moment it loads.
      onMedia(['ended', 'emptied', 'loadstart'], () => { done = true; }, ctx.signal);
      onMedia(['playing'], () => { if (done) { done = false; pause(); } }, ctx.signal);
    }, minutes * 60_000);
    return () => clearTimeout(timer);
  },
};
