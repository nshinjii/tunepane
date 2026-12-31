import { cover, fill, h } from '../dom';
import { onLibraryChanged } from '../library';
import { addList, ownList, ownLists, ownProblem, RECENT, removeList, rename, takeOut, type OwnList } from '../own';
import { playSongs, shuffled } from '../play';
import { shell } from '../shell-link';
import { copyPlaylist, sharePlaylist } from './share';
import { addSongs } from './add-songs';
import type { Page } from './index';

const count = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'song' : 'songs'}`;
const covers = (l: OwnList) => h('span', { className: 'covers', 'aria-hidden': 'true' }, ...l.songs.slice(0, 4).map((s) => cover(s.art)));
const failed = (e: unknown) => shell.notify(`That wasn’t saved. ${e instanceof Error ? e.message : String(e)}`);

let which = '';
export function openOwn(id: string): void { which = id; shell.show('playlist'); }

const SOME = 200;
/** One of your playlists: play it, change it, share it. */
export const playlist: Page = (signal) => {
  const id = which;
  // The search stays put while the playlist around it changes.
  const [top, adding, list] = [h('div', {}), h('div', { hidden: true }), h('div', {})];
  const page = h('div', { className: 'own' }, top, adding, list);
  const add = h('button', { className: 'plain', 'aria-expanded': 'false', onclick: () => showAdd(!!adding.hidden) }, 'Add songs');
  const showAdd = (on: boolean) => {
    adding.hidden = !on;
    add.setAttribute('aria-expanded', String(on));
    fill(adding, on && addSongs(id, signal));
    if (on) adding.querySelector('input')?.focus({ preventScroll: true });
  };
  let shown = 0;
  let seen: IntersectionObserver | null = null;
  signal.addEventListener('abort', () => seen?.disconnect());
  let drawn = '';
  const draw = () => {
    const l = ownList(id);
    if (!l) return fill(page, h('h1', {}, 'Playlists'), h('p', { className: 'lead' }, 'That playlist isn’t here any more.'));
    // Another list changing shouldn't lose your place in this one.
    const is = JSON.stringify([l.title, l.songs.map((s) => s.id)]);
    if (is === drawn) return;
    drawn = is;
    const ids = l.songs.map((s) => s.id);
    const name = h('h1', {}, l.title);
    const change = h('button', { className: 'plain', onclick: () => {
      const box = h('input', { type: 'text', value: l.title, maxLength: 150, 'aria-label': 'Playlist name', spellcheck: false });
      const done = () => { const to = box.value.trim(); if (to && to !== l.title) rename(id, to).catch(failed); else box.replaceWith(name); };
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); if (e.key === 'Escape') { e.stopPropagation(); box.value = l.title; box.blur(); } });
      box.addEventListener('blur', done, { once: true });
      name.replaceWith(box);
      box.select();
    } }, 'Rename');
    const away = h('button', { className: 'plain' }, id === RECENT ? 'Clear' : 'Delete');
    away.addEventListener('click', () => {
      if (away.dataset.sure !== '1') { away.dataset.sure = '1'; away.textContent = id === RECENT ? 'Click again to clear' : 'Click again to delete'; return; }
      removeList(id).then(() => { shell.show('mine'); shell.notify(id === RECENT ? 'Cleared Recent Plays.' : `Deleted ${l.title}.`); }, failed);
    });
    const rows = h('ol', {});
    const end = h('div', {});
    const before = shown;
    shown = 0;
    seen?.disconnect();
    const more = () => {
      rows.append(...l.songs.slice(shown, shown + SOME).map((s, k) => {
        const at = shown + k;
        return h('li', {}, h('button', { className: 'entry', title: `Play ${s.title}`, onclick: () => void playSongs(ids.slice(at)) }, cover(s.art), h('span', {}, h('strong', {}, s.title), h('small', {}, s.artist))),
          id !== RECENT && h('button', { className: 'out', title: 'Take out of this playlist', 'aria-label': `Take ${s.title} out`, onclick: () => void takeOut(id, at, s.id).catch(failed) }, '×'));
      }));
      shown += SOME;
      if (shown >= l.songs.length) seen?.disconnect();
    };
    seen = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) more(); }, { rootMargin: '600px' });
    fill(top, h('div', { className: 'listing' }, covers(l), h('span', {}, name, h('small', {}, id === RECENT ? `${count(ids.length)}. The last 50 you played, newest first.` : count(ids.length)))),
      h('div', { className: 'actions' }, h('button', { className: 'primary', disabled: !ids.length, onclick: () => void playSongs(ids) }, 'Play'), h('button', { className: 'plain', disabled: !ids.length, onclick: () => void playSongs(shuffled(ids)) }, 'Shuffle'), id !== RECENT && add,
        h('button', { className: 'plain', disabled: !ids.length, onclick: () => sharePlaylist(`own:${id}`, l.title) }, 'Share'), h('button', { className: 'plain', disabled: !ids.length, onclick: () => copyPlaylist(`own:${id}`, l.title) }, 'Copy'), id !== RECENT && change, away));
    fill(list, !ids.length && h('p', { className: 'lead' }, 'Nothing in here yet. Search above to add your first songs.'), rows, end);
    // As far down as it was, so adding a song doesn't move the page.
    do more(); while (shown < before && shown < l.songs.length);
    if (shown < l.songs.length) seen.observe(end);
  };
  draw();
  if (id !== RECENT && ownList(id)?.songs.length === 0) requestAnimationFrame(() => showAdd(true));
  onLibraryChanged(draw, signal);
  return page;
};

/** Every playlist you've saved in Tunepane. */
export const mine: Page = (signal) => {
  const page = h('div', { className: 'mine' });
  const draw = () => {
    const all = ownLists();
    const problem = ownProblem();
    fill(page, h('h1', {}, 'Your Library'), h('p', { className: 'lead' }, 'Your playlists are kept on this PC. You don’t need an account.'),
      h('div', { className: 'actions' }, h('button', { className: 'primary', onclick: () => addList('New playlist', []).then(openOwn, failed) }, 'New playlist'), h('button', { className: 'plain', onclick: () => shell.show('share') }, 'Add from a link, a code or Spotify')),
      problem && h('p', { role: 'alert' }, problem),
      h('div', { className: 'shelf' }, ...all.map((l) => h('button', { className: 'listing', onclick: () => openOwn(l.id) }, covers(l), h('span', {}, h('strong', {}, l.title), h('small', {}, count(l.songs.length)))))));
  };
  draw();
  onLibraryChanged(draw, signal);
  return page;
};
