import { cover, fill, h } from '../dom';
import { describe, findPlaylists, findSong, playlistSongs, type FoundList } from '../library';
import { addTo, ownList, ownLists, type OwnSong } from '../own';
import { fromCode } from '../share-code';
import { shell } from '../shell-link';

const songs = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'song' : 'songs'}`;
const words = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : 'YouTube Music didn’t answer. Try again in a moment.');

/** One box to find songs or whole playlists, or to paste a link or a code, and put them in this playlist. */
export function addSongs(id: string, signal: AbortSignal): HTMLElement {
  const box = h('input', { type: 'text', placeholder: 'Search for songs or playlists, or paste a link or a code', 'aria-label': 'Find something to add', spellcheck: false });
  const out = h('div', { role: 'status' });
  const has = (song: string) => !!ownList(id)?.songs.some((s) => s.id === song);
  const row = (art: string, title: string, detail: string, button: HTMLButtonElement) => h('li', {}, cover(art), h('span', {}, h('strong', {}, title), h('small', {}, detail)), button);

  const one = (s: OwnSong) => {
    const b = h('button', { className: 'plain', 'aria-label': `Add ${s.title}`, disabled: has(s.id) }, has(s.id) ? 'Added' : 'Add');
    b.addEventListener('click', () => {
      b.disabled = true;
      addTo(id, [s]).then(() => { b.textContent = 'Added'; }, (e: unknown) => { b.disabled = false; shell.notify(`That wasn’t added. ${words(e)}`); });
    });
    return row(s.art, s.title, s.artist, b);
  };
  /** Adds what isn't in here yet, so adding a playlist twice doesn't double it. */
  const many = (art: string, title: string, detail: string, read: (progress: (n: number) => void) => Promise<OwnSong[]>) => {
    const b = h('button', { className: 'plain', 'aria-label': `Add all of ${title}` }, 'Add all');
    b.addEventListener('click', () => {
      b.disabled = true;
      b.textContent = 'Adding…';
      read((n) => { b.textContent = `${n.toLocaleString()}…`; }).then(async (all) => {
        if (!all.length) throw new Error('There are no songs in it. It may be private or empty.');
        const seen = new Set(ownList(id)?.songs.map((s) => s.id));
        const fresh = all.filter((s) => !seen.has(s.id) && !!seen.add(s.id));
        if (fresh.length) await addTo(id, fresh);
        b.textContent = 'Added';
        const twice = all.length - fresh.length;
        shell.notify(`${fresh.length ? `Added ${songs(fresh.length)} from ${title}.` : `Everything in ${title} is already here.`}${fresh.length && twice ? ` ${twice.toLocaleString()} already here.` : ''}`);
      }).catch((e: unknown) => { b.disabled = false; b.textContent = 'Add all'; shell.notify(`That wasn’t added. ${words(e)}`); });
    });
    return row(art, title, detail, b);
  };
  const youtube = async (list: string, progress: (n: number) => void) => (await playlistSongs(`VL${list}`, progress)).rows.filter((r) => r.id).map(({ id, title, artist, art }) => ({ id, title, artist, art }));
  const theirs = (l: FoundList) => many(l.art, l.title, l.detail, (progress) => youtube(l.id, progress));
  const section = (title: string, rows: HTMLElement[]) => (rows.length ? [h('h3', {}, title), h('ul', {}, ...rows)] : []);

  let turn = 0;
  const look = async () => {
    const mine = ++turn;
    const text = box.value.trim();
    if (!text) {
      return fill(out, ...section('Your other playlists', ownLists().filter((l) => l.id !== id && l.songs.length).map((l) => many(l.songs.find((s) => s.art)?.art ?? '', l.title, songs(l.songs.length), async () => l.songs))));
    }
    try {
      const code = fromCode(text);
      const list = /[?&]list=([\w-]+)/.exec(text)?.[1];
      if (code) return fill(out, h('ul', {}, many('', code.title || 'Shared playlist', songs(code.ids.length), (progress) => describe(code.ids, progress))));
      if (list) return fill(out, h('ul', {}, many('', 'The playlist in that link', '', (progress) => youtube(list, progress))));
      fill(out, h('p', {}, 'Searching…'));
      // Either may fail on its own without hiding the other.
      const [found, lists] = await Promise.allSettled([findSong(text, 12), findPlaylists(text)]);
      if (signal.aborted || mine !== turn) return;
      if (found.status === 'rejected' && lists.status === 'rejected') throw found.reason;
      const rows = [...section('Songs', found.status === 'fulfilled' ? found.value.map(one) : []), ...section('Playlists', lists.status === 'fulfilled' ? lists.value.map(theirs) : [])];
      fill(out, ...(rows.length ? rows : [h('p', {}, 'Nothing found. Try the song’s name and the artist.')]));
    } catch (e) { if (!signal.aborted && mine === turn) fill(out, h('p', {}, words(e))); }
  };
  let wait = 0;
  box.addEventListener('input', () => { clearTimeout(wait); wait = window.setTimeout(() => void look(), 350); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(wait); void look(); } });
  signal.addEventListener('abort', () => clearTimeout(wait));
  void look();
  return h('div', { className: 'card connect adder' }, h('h2', {}, 'Add songs'), box, out);
}
