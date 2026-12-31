import { signedIn } from '../account';
import { fill, h } from '../dom';
import { playlists, playlistSongs, type Row } from '../library';
import { onListen } from '../listens';
import { native } from '../store';
import type { Plugin } from './types';

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** One line of a spreadsheet file. */
function csv(cells: (string | number)[]): string {
  return cells.map((c) => {
    // A title starting like a formula would run as one in Excel.
    const text = typeof c === 'string' && /^[=+\-@\t]/.test(c) ? `'${c}` : String(c);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  }).join(',');
}
/** Starts with a mark that makes Excel read accents and other alphabets properly. */
const sheet = (rows: (string | number)[][]) => `\ufeff${rows.map(csv).join('\r\n')}\r\n`;

/** The same song under slightly different names, such as "Song (Official Video)". */
export function duplicates(rows: Row[]): Row[][] {
  const plain = (s: string) => s.toLowerCase().replace(/[([](official|lyrics?|audio|video|hd|4k|visuali[sz]er|remaster(ed)?|\d{4} remaster(ed)?)[^)\]]*[)\]]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = `${plain(r.title)}|${plain(r.artist.split(/,|&| • /)[0] ?? '')}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

export const playlistTools: Plugin = {
  id: 'playlist-tools',
  name: 'Playlist Tools',
  category: 'Library',
  description: 'Save a playlist as a spreadsheet, or find songs that are in it twice.',
  compatibility: 'Your playlists, or any public one by its link',
  resources: 'None',
  permissions: ['See your playlists', 'Save files to Downloads'],
  options: [],
  start() {},
  panel() {
    const pick = h('select', { 'aria-label': 'Playlist' }, h('option', { value: '' }, signedIn() ? 'Loading your playlists…' : 'Sign in to see yours'));
    const link = h('input', { type: 'text', placeholder: 'Or paste a playlist link', 'aria-label': 'Playlist link', spellcheck: false });
    const out = h('div', { className: 'found', role: 'status' });
    void playlists().then((all) => {
      if (all.length) fill(pick, ...all.map((t) => h('option', { value: (t.endpoint as { browseEndpoint: { browseId: string } }).browseEndpoint.browseId }, t.title)));
    }).catch(() => {});
    const buttons: HTMLButtonElement[] = [];
    const run = (label: string, f: (name: string, rows: Row[]) => Promise<void> | void) => {
      const b = h('button', { className: 'plain' }, label);
      b.addEventListener('click', () => {
        const pasted = link.value.trim();
        const list = /[?&]list=([\w-]+)/.exec(pasted)?.[1];
        if (pasted && !list) return fill(out, h('p', {}, 'That link has no playlist in it.'));
        const id = list ? `VL${list}` : pick.value;
        if (!id) return fill(out, h('p', {}, 'Choose a playlist or paste a link first.'));
        buttons.forEach((x) => { x.disabled = true; });
        const count = h('p', {}, 'Reading the playlist…');
        fill(out, count);
        playlistSongs(id, (n) => { count.textContent = `Reading the playlist… ${n} songs`; })
          .then(({ title, rows }) => { if (!rows.length) throw new Error('Tunepane couldn’t find any songs there. It may be private or empty.'); return f(title, rows); })
          .catch((e: unknown) => fill(out, h('p', {}, words(e))))
          .finally(() => buttons.forEach((x) => { x.disabled = false; }));
      });
      buttons.push(b);
      return b;
    };
    return h('div', { className: 'connect' }, pick, link, h('div', { className: 'actions' },
      run('Save as spreadsheet', async (name, rows) => {
        const path = await native.exportFile(name || 'playlist', sheet([['Title', 'Artist', 'Album', 'Length', 'Link'],
          ...rows.map((r) => [r.title, r.artist, r.album, r.length, r.id ? `https://music.youtube.com/watch?v=${r.id}` : ''])]));
        fill(out, h('p', {}, `${rows.length} songs saved to ${path}`));
      }),
      run('Find duplicates', (_, rows) => {
        const twice = duplicates(rows);
        fill(out, h('p', {}, twice.length ? `${twice.length} of ${rows.length} songs look repeated. Remove extras in the playlist itself.` : `No repeats in ${rows.length} songs.`),
          twice.length > 0 && h('ul', {}, ...twice.slice(0, 200).map((g) => h('li', {}, `${g[0]!.title} by ${g[0]!.artist} (songs ${g.map((r) => r.number).join(' and ')})`))));
      })), out);
  },
};

interface History { songs: Record<string, { t: string; a: string; s: number; n: number }>; days: Record<string, number> }
const KEEP_SONGS = 5000;
let history: History | null = null;
let historyChanged = () => {};

const day = (back = 0) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const span = (s: number) => (s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`);

/** What's been counted, for the Stats page. Null until it's loaded or while it's off. */
export function listening() {
  if (!history) return null;
  const { songs: all, days } = history;
  const songs = Object.values(all);
  const artists = new Map<string, number>();
  for (const s of songs) if (s.a) artists.set(s.a, (artists.get(s.a) ?? 0) + s.s);
  const back = (n: number) => Array.from({ length: n }, (_, i): [string, number] => [day(n - 1 - i), Math.floor(days[day(n - 1 - i)] ?? 0)]);
  return {
    today: Math.floor(days[day()] ?? 0), week: back(7).reduce((n, [, s]) => n + s, 0), total: Math.floor(songs.reduce((n, s) => n + s.s, 0)), count: songs.length, days: back(14),
    songs: songs.sort((a, b) => b.s - a.s).slice(0, 5).map((s) => ({ name: s.t, by: s.a, seconds: Math.floor(s.s) })),
    artists: [...artists].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, s]) => ({ name, seconds: Math.floor(s) })),
  };
}

export const listeningStats: Plugin = {
  id: 'listening-stats',
  name: 'Listening Stats',
  category: 'Library',
  description: 'Counts your listening time and your most played songs and artists, from when you switch it on.',
  compatibility: 'Everything you play in Tunepane',
  resources: 'Very low',
  permissions: ['Keep a listening history on this PC'],
  options: [],
  start(ctx) {
    let changed = false;
    const save = () => {
      if (!changed || !history) return;
      changed = false;
      native.historySet(history).catch((e: unknown) => { changed = true; ctx.status(words(e)); });
    };
    void native.historyGet().then((h) => {
      if (ctx.signal.aborted) return;
      // Never written before it's read, so a slow disk can't wipe it.
      history = { songs: h?.songs ?? {}, days: h?.days ?? {} };
      historyChanged();
      const entry = (l: { id: string; title: string; artist: string }) => (history!.songs[l.id] ??= { t: l.title, a: l.artist, s: 0, n: 0 });
      onListen({
        time: (l, seconds) => {
          if (!history) return;
          entry(l).s += seconds;
          history.days[day()] = (history.days[day()] ?? 0) + seconds;
          changed = true;
        },
        done: (l) => {
          if (!history) return;
          Object.assign(entry(l), { t: l.title, a: l.artist }).n++;
          const all = Object.entries(history.songs);
          if (all.length > KEEP_SONGS) history.songs = Object.fromEntries(all.sort((a, b) => b[1].s - a[1].s).slice(0, KEEP_SONGS - 500));
          changed = true;
          save();
          historyChanged();
        },
      }, ctx.signal);
    }, (e: unknown) => ctx.status(words(e)));
    const timer = setInterval(save, 60_000);
    window.addEventListener('pagehide', save, { signal: ctx.signal });
    return () => { clearInterval(timer); save(); history = null; historyChanged(); };
  },
  panel() {
    const box = h('div', { className: 'connect' });
    historyChanged = () => {
      if (!history) return fill(box);
      const songs = Object.values(history.songs);
      const total = songs.reduce((n, s) => n + s.s, 0);
      const week = Array.from({ length: 7 }, (_, i) => history!.days[day(i)] ?? 0).reduce((a, b) => a + b, 0);
      const artists = new Map<string, number>();
      for (const s of songs) artists.set(s.a, (artists.get(s.a) ?? 0) + s.s);
      const top = <T>(all: T[], by: (x: T) => number) => [...all].sort((a, b) => by(b) - by(a)).slice(0, 5);
      const list = (title: string, items: [string, number][]) => items.length > 0 && h('div', {}, h('h3', {}, title), h('ol', {}, ...items.map(([name, s]) => h('li', {}, h('span', {}, name), h('small', {}, span(s))))));
      const clear = h('button', { className: 'plain' }, 'Clear');
      clear.addEventListener('click', () => {
        if (clear.dataset.sure !== '1') { clear.dataset.sure = '1'; clear.textContent = 'Click again to clear everything'; return; }
        history = { songs: {}, days: {} };
        void native.historySet(null);
        historyChanged();
      });
      fill(box,
        h('dl', {}, h('dt', {}, 'Today'), h('dd', {}, span(history.days[day()] ?? 0)), h('dt', {}, 'Last 7 days'), h('dd', {}, span(week)), h('dt', {}, 'All time'), h('dd', {}, span(total))),
        list('Top songs', top(songs, (s) => s.s).map((s) => [`${s.t}, ${s.a}`, s.s])),
        list('Top artists', top([...artists], (x) => x[1])),
        !songs.length && h('p', {}, 'Play some music and it shows up here.'),
        h('div', { className: 'actions' },
          songs.length > 0 && h('button', { className: 'plain', onclick: () => {
            const rows = [...songs].sort((a, b) => b.s - a.s).map((s) => [s.t, s.a, s.n, Math.round(s.s / 60)]);
            void native.exportFile('listening history', sheet([['Title', 'Artist', 'Plays', 'Minutes'], ...rows])).then((p) => box.append(h('p', { className: 'status' }, `Saved to ${p}`)));
          } }, 'Save as spreadsheet'),
          songs.length > 0 && clear));
    };
    historyChanged();
    return box;
  },
};

export const LIBRARY: readonly Plugin[] = [playlistTools, listeningStats];
