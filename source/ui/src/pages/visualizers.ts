import { h } from '../dom';
import { onMedia, track } from '../player';
import { store } from '../store';
import { VISUALS } from '../visuals/options';
import { openStage } from '../visuals/stage';
import { toggleMini } from '../visuals/mini';
import { visualizer } from '../visuals/view';
import type { Page } from './index';
import { controls } from './plugins';

export const visualizers: Page = (signal) => {
  signal.addEventListener('abort', () => store.flush());
  const hint = h('p', { hidden: track()?.playing }, 'Play a song to see it move.');
  onMedia(['play', 'playing', 'pause'], (v) => { hint.hidden = !v.paused; }, signal);
  return h('div', {},
    h('h1', {}, 'Visualizers'),
    h('div', { className: 'card preview' }, visualizer(signal), hint),
    h('div', { className: 'card' }, h('header', {},
      h('div', {}, h('strong', {}, 'Now Playing'), h('p', {}, 'Artwork, visualizer and lyrics on a screen of their own. Ctrl+Shift+F opens it from anywhere in Tunepane, Esc closes it.')),
      h('button', { className: 'primary', onclick: openStage }, 'Open Now Playing'))),
    h('div', { className: 'card' }, h('header', {},
      h('div', {}, h('strong', {}, 'Mini player'), h('p', {}, 'A small window that stays on top of other apps, with lyrics if you make it tall enough. Ctrl+Shift+M opens and closes it. Drag it by the artwork.')),
      h('button', { className: 'plain', onclick: toggleMini }, 'Open mini player'))),
    h('div', { className: 'card' }, h('strong', {}, 'Visualizer settings'), controls(VISUALS),
      h('p', { className: 'fine' }, 'Visualizers follow the sound that’s really playing. They stop when the music does, and use no power while nothing shows them. Low RAM Mode hides the one above the player bar.')));
};
