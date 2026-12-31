import { h } from '../dom';
import { LYRICS } from '../lyrics/options';
import { shell } from '../shell-link';
import { song } from '../player';
import { store } from '../store';
import type { Page } from './index';
import { controls } from './plugins';

/** Settings only. The lyrics themselves are in the song's Lyrics tab. */
export const lyrics: Page = (signal) => {
  signal.addEventListener('abort', () => store.flush());
  const playing = song();
  const back = h('button', { className: 'primary', onclick: () => shell.lyrics() }, 'Show lyrics');
  return h('div', {},
    h('h1', {}, 'Lyrics'),
    h('div', { className: 'card' }, h('header', {},
      h('div', {}, h('strong', {}, playing?.title ?? 'Nothing is playing'),
        h('p', {}, playing ? playing.artist : 'Play a song, then open its Lyrics tab or choose Lyrics up here.')),
      playing && back)),
    h('div', { className: 'card' }, h('strong', {}, 'Lyrics settings'), controls(LYRICS),
      h('p', { className: 'fine' }, 'lrclib.net is a free community library. It gets the song’s title and artist, only while the Lyrics tab is open. Most lyrics are timed line by line, so Tunepane estimates when each word is sung.')));
};
