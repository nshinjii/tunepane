// YouTube Music's own Save buttons want an account, and take one song, part of the queue or only a bookmark.
// These save the whole playlist, or the one song you meant, to your own library in Tunepane.
import { signedIn } from './account';
import { h } from './dom';
import { addSongs, describe, listId, playlists, playlistSongs, type Tile } from './library';
import { openMenu } from './menu';
import { onNavigate } from './music';
import { addList, addTo, like, ownLists, RECENT, type OwnSong } from './own';
import { openOwn } from './pages/playlist';
import { shell } from './shell-link';

interface Data { icon?: { iconType?: string }; defaultIcon?: { iconType?: string } }
interface Element2 extends HTMLElement { data?: Data & { videoId?: string } }
const words = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : 'YouTube Music didn’t answer. Try again in a moment.');
const songs = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'song' : 'songs'}`;

/** A playlist that can be read as a whole. Mixes are made up as they go, so they can't. */
const whole = (list: string | null): list is string => !!list && /^(PL|OLAK|RDCLAK|LM|FL|UU|EL|SE)/.test(list);
/** The same page has two addresses, depending on how it was opened. */
const listHere = () => new URLSearchParams(location.search).get('list') ?? /^\/browse\/VL([\w-]+)/.exec(location.pathname)?.[1] ?? null;

const busy = new Set<string>();
/** Puts every song of a YouTube playlist in Your Library, in one press. */
export async function saveWhole(list: string): Promise<void> {
  const have = ownLists().find((l) => l.from === list);
  if (have) { openOwn(have.id); return shell.notify(`${have.title} is already in Your Library.`); }
  if (busy.has(list)) return;
  busy.add(list);
  shell.notify('Saving…');
  try {
    const { title, rows } = await playlistSongs(`VL${list}`, (n) => shell.notify(`Saving… ${songs(n)}`));
    const all = rows.filter((r) => r.id).map(({ id, title, artist, art }): OwnSong => ({ id, title, artist, art }));
    if (!all.length) throw new Error('It may be private or empty.');
    await addList(title || 'Saved playlist', all, list);
    shell.notify(`Saved ${title || 'the playlist'} to Your Library: ${songs(all.length)}.`);
  } catch (e) { shell.notify(`It wasn’t saved. ${words(e)}`); } finally { busy.delete(list); }
}

/** Asks which playlist a song goes in. */
function choose(id: string, x: number, y: number): void {
  const save = async (to: string | null) => {
    try {
      const [song] = await describe([id], () => {});
      if (!song) throw new Error('YouTube Music doesn’t have that song any more.');
      if (to) await addTo(to, [song]); else await addList(song.title, [song]);
      shell.notify(`Saved ${song.title} to ${to ? ownLists().find((l) => l.id === to)?.title : 'a new playlist'}.`);
    } catch (e) { shell.notify(`It wasn’t saved. ${words(e)}`); }
  };
  const youtube = (t: Tile) => void addSongs(listId(t).slice(2), [id], () => {}).then((n) => shell.notify(n ? `Saved it to ${t.title}.` : `YouTube Music didn’t add it to ${t.title}.`), (e: unknown) => shell.notify(`It wasn’t saved. ${words(e)}`));
  const box = openMenu('Save to playlist', x, y, (item) => {
    // YouTube's own box would offer to make it public, so people who signed in get their playlists here instead.
    if (signedIn()) playlists().then((all) => box.append(...all.filter((t) => !/^VL(LM|SE|RD)/.test(listId(t))).map((t) => item(`${t.title} (YouTube)`, () => youtube(t)))), () => {});
    return [h('p', {}, h('strong', {}, 'Save to playlist')), item('New playlist', () => void save(null)), ...ownLists().filter((l) => l.id !== RECENT).map((l) => item(l.title, () => void save(l.id)))];
  });
}

export function mountSave(): void {
  window.addEventListener('click', (e) => {
    const path = e.composedPath().filter((x): x is Element2 => x instanceof HTMLElement);
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };

    // "Save" above the queue.
    const chip = path.find((x) => x.localName === 'ytmusic-chip-cloud-chip-renderer' && x.data?.icon?.iconType === 'ADD_TO_PLAYLIST');
    const queue = chip?.closest('ytmusic-queue-header-renderer');
    if (queue) {
      stop();
      const list = listHere();
      if (whole(list)) return void saveWhole(list);
      const title = queue.querySelector('.subtitle')?.textContent?.trim() || 'My queue';
      const ids = [...document.querySelectorAll<Element2>('ytmusic-player-queue #contents ytmusic-player-queue-item')].filter((x) => !x.closest('[hidden]')).map((x) => x.data?.videoId ?? '').filter((id) => id.length === 11);
      shell.notify('Saving…');
      return void describe(ids, () => {}).then(async (all) => { await addList(title, all); shell.notify(`Saved ${title} to Your Library: ${songs(all.length)}.`); }).catch((x: unknown) => shell.notify(`It wasn’t saved. ${words(x)}`));
    }

    // The bookmark on a playlist's page would only ask a guest to sign in.
    const mark = path.find((x) => x.localName === 'ytmusic-toggle-button-renderer' && /^BOOKMARK/.test(x.data?.defaultIcon?.iconType ?? ''));
    const here = listHere();
    if (mark && !signedIn() && whole(here)) { stop(); return void saveWhole(here); }

    // In a song's or playlist's menu.
    const item = path.find((x) => x.parentElement?.closest('ytmusic-menu-popup-renderer') && ['ADD_TO_PLAYLIST', 'FAVORITE'].includes((x.data?.icon ?? x.data?.defaultIcon)?.iconType ?? ''));
    if (!item) return;
    const liking = item.data?.defaultIcon?.iconType === 'FAVORITE';
    if (liking && signedIn()) return;
    // A guest's item says nothing about the song, but its neighbours do.
    const near = JSON.stringify([...item.parentElement!.children].map((x) => (x as Element2).data ?? null));
    const song = /"queueTarget":\{"videoId":"([\w-]{11})"/.exec(near)?.[1];
    const list = /"queueTarget":\{"playlistId":"([\w-]+)"/.exec(near)?.[1];
    if (!song && !whole(list ?? null)) return;
    stop();
    const { left, top } = item.getBoundingClientRect();
    item.closest<HTMLElement & { close?(): void }>('tp-yt-iron-dropdown')?.close?.();
    if (!song) return void saveWhole(list!);
    if (liking) return void describe([song], () => {}).then(async ([s]) => { if (s) shell.notify(await like(s) ? `Added ${s.title} to Liked songs.` : `Took ${s.title} out of Liked songs.`); }).catch((x: unknown) => shell.notify(words(x)));
    choose(song, left, top);
  }, true);

  // A button on every playlist's page, beside the bookmark.
  let tries = 0;
  const place = () => {
    if (location.pathname === '/watch' || !listHere()) return;
    const row = document.querySelector('ytmusic-browse-response:not([hidden]) ytmusic-responsive-header-renderer #action-buttons');
    if (!row) { if (tries++ < 40) setTimeout(place, 250); return; }
    if (document.getElementById('byco-save-all')?.previousElementSibling === row) return;
    document.getElementById('byco-save-all')?.remove();
    row.after(h('button', { id: 'byco-save-all', onclick: () => { const list = listHere(); if (list) void saveWhole(list); } }, 'Save to Your Library'));
  };
  const start = () => { tries = 0; place(); };
  onNavigate(start);
  start();
}
