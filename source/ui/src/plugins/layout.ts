// Plugins that rearrange the window. Each one works alone or with the others.
import { signedIn, signIn } from '../account';
import { coloursOf, onArt } from '../art';
import { fill, h } from '../dom';
import { glassHost } from '../glass';
import { listId, openTile, playlists, recentSongs, rememberSongs, type Tile } from '../library';
import { lyricsView } from '../lyrics/view';
import { currentPage, go, onNavigate } from '../music';
import { copyPlaylist, pasteFromClipboard, sharePlaylist } from '../pages/share';
import { command, media, onMedia, onSong, openPlayerPage, song } from '../player';
import { shell } from '../shell-link';
import { borrowColours } from '../theme/apply';
import type { Plugin, PluginContext } from './types';

const common = { category: 'Layout' as const, compatibility: 'Every page' };
// Not a constant: this file loads before the page exists.
const root = () => document.documentElement;

function onClass(name: string, signal: AbortSignal): void {
  root().classList.add(name);
  signal.addEventListener('abort', () => root().classList.remove(name));
}

/** Your playlists and recent songs, kept up to date. */
function followLibrary(draw: (lists: Tile[], songs: Tile[], note: string) => void, ctx: PluginContext): void {
  let lists: Tile[] = [];
  let note = '';
  let loaded = 0;
  const show = () => { if (!ctx.signal.aborted) draw(lists, recentSongs(), note); };
  const load = () => {
    if (Date.now() - loaded < 60_000) return;
    loaded = Date.now();
    playlists().then((l) => { lists = l; note = ''; show(); }, () => { note = 'Couldn’t get your playlists.'; show(); });
  };
  rememberSongs(show, ctx.signal);
  onNavigate(load, ctx.signal);
  show();
  load();
}

/** Small buttons that choose what a list shows. */
function chips(names: string[], pick: (name: string) => void): HTMLElement {
  const all = names.map((n) => h('button', { className: 'chip', 'aria-pressed': String(n === names[0]), onclick: () => {
    all.forEach((b) => b.setAttribute('aria-pressed', String(b.textContent === n)));
    pick(n);
  } }, n));
  return h('div', { className: 'chips' }, ...all);
}

const picture = (src: string) => h('span', { className: 'art' }, src.startsWith('https://') && h('img', { src, alt: '', loading: 'lazy' }));

/** What right-clicking offers: on a playlist, or on the space around them. */
function menu(e: MouseEvent, t?: Tile): void {
  const id = t && listId(t);
  if (t && !id) return;
  e.preventDefault();
  e.stopPropagation();
  const { host, shadow } = glassHost('byco-menu');
  const done = new AbortController();
  const close = () => { done.abort(); host.remove(); };
  const item = (label: string, act: () => void) => h('button', { role: 'menuitem', onclick: () => { close(); act(); } }, label);
  const box = h('div', { className: 'menu', role: 'menu', 'aria-label': t?.title ?? 'Playlists' },
    t && item('Open', () => { shell.close(); openTile(t); }),
    t && id && item('Copy', () => copyPlaylist(id, t.title)),
    item('Paste playlist', pasteFromClipboard),
    t && id && item('Share as code or QR', () => sharePlaylist(id, t.title)));
  shadow.append(box);
  document.body.append(host);
  // The keyboard's menu key has no pointer, so it opens on the playlist itself.
  const at = (e.currentTarget as HTMLElement).getBoundingClientRect();
  const [x, y] = e.clientX || e.clientY ? [e.clientX, e.clientY] : [at.left + 20, at.top + 20];
  box.style.left = `${Math.max(8, Math.min(x, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${Math.max(8, Math.min(y, innerHeight - box.offsetHeight - 8))}px`;
  box.querySelector('button')!.focus({ preventScroll: true });
  const on = { signal: done.signal, capture: true };
  window.addEventListener('pointerdown', (p) => { if (!p.composedPath().includes(box)) close(); }, on);
  window.addEventListener('keydown', (k) => {
    if (k.key === 'Escape') { k.stopPropagation(); close(); }
    if (k.key !== 'ArrowDown' && k.key !== 'ArrowUp') return;
    k.preventDefault();
    const now = shadow.activeElement;
    ((k.key === 'ArrowDown' ? now?.nextElementSibling : now?.previousElementSibling) as HTMLElement | null)?.focus();
  }, on);
  for (const gone of ['blur', 'resize', 'wheel']) window.addEventListener(gone, close, on);
}
const tile = (t: Tile, detail: boolean) => h('button', { className: detail ? 'entry' : 'pick', title: t.title, onclick: () => openTile(t), oncontextmenu: (e: MouseEvent) => menu(e, t),
  onkeydown: (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === 'c' && listId(t)) { e.preventDefault(); copyPlaylist(listId(t), t.title); } } },
  picture(t.art), h('span', {}, h('strong', {}, t.title), detail && h('small', {}, t.detail)));

export const hideRecommendations: Plugin = {
  ...common,
  id: 'hide-recommendations',
  name: 'Hide Recommendations',
  description: 'Home shows only your own playlists and the songs you played last, once there are some.',
  compatibility: 'Playlists need you to be signed in',
  resources: 'None',
  permissions: ['Change how pages look', 'See your playlists', 'Remember the last 12 songs on this PC'],
  options: [
    { key: 'tabs', label: 'Also hide Comments and Related on songs', type: 'toggle', default: true },
  ],
  start(ctx) {
    if (ctx.option<boolean>('tabs')) onClass('byco-own-tabs', ctx.signal);
    const { host, shadow } = glassHost('byco-home');
    const box = h('div', { className: 'group' });
    const home = h('div', { className: 'home', oncontextmenu: (e: MouseEvent) => menu(e) }, chips(['All', 'Playlists', 'Recent'], (n) => { box.dataset.show = n; }), box);
    shadow.append(home);
    const place = () => {
      // A song's page opens on top of Home, which is still there underneath.
      if (!location.pathname.startsWith('/watch')) root().classList.toggle('byco-at-home', currentPage() === 'home');
      const page = document.querySelector('ytmusic-browse-response #content-wrapper');
      if (page && host.parentElement !== page) page.prepend(host);
    };
    onNavigate(place, ctx.signal);
    place();
    followLibrary((lists, songs, note) => {
      // Someone new would find an empty page, so they keep YouTube Music's until something here is theirs.
      const own = signedIn() || songs.length > 0;
      home.hidden = !own;
      root().classList.toggle('byco-own-home', own);
      fill(box,
        h('div', { className: 'tiles-own' }, ...lists.slice(0, 12).map((t) => Object.assign(tile(t, false), { className: 'pick Playlists' })), ...songs.map((t) => Object.assign(tile(t, false), { className: 'pick Recent' }))),
        note && h('p', {}, note),
        !lists.length && !songs.length && h('p', { className: 'message' }, 'Search for a song to start. What you play shows up here.'),
        !signedIn() && h('p', {}, 'Sign in to see your playlists here too.'));
    }, ctx);
    return () => { host.remove(); root().classList.remove('byco-at-home', 'byco-own-home'); };
  },
};

export const librarySidebar: Plugin = {
  ...common,
  id: 'library-sidebar',
  name: 'Library Sidebar',
  description: 'Your playlists and recent songs down the left side.',
  compatibility: 'Playlists need you to be signed in',
  resources: 'Very low',
  permissions: ['Change how pages look', 'See your playlists', 'Remember the last 12 songs on this PC'],
  options: [],
  start(ctx) {
    onClass('byco-left', ctx.signal);
    const { host, shadow } = glassHost('byco-library');
    const box = h('div', { className: 'entries' });
    shadow.append(h('aside', { className: 'side left', 'aria-label': 'Your library', oncontextmenu: (e: MouseEvent) => menu(e) },
      h('header', {}, h('strong', {}, 'Your Library'), h('button', { className: 'plain', onclick: () => { shell.close(); go('library'); } }, 'Open')), chips(['All', 'Playlists', 'Recent'], (n) => { box.dataset.show = n; }), box));
    document.body.append(host);
    followLibrary((lists, songs, note) => {
      const entry = (t: Tile) => {
        const e = tile(t, true);
        e.addEventListener('click', () => shell.close());
        return e;
      };
      fill(box,
        ...lists.map((t) => Object.assign(entry(t), { className: 'entry Playlists' })),
        !signedIn() && h('div', { className: 'ask' }, h('p', {}, 'Sign in to see your playlists.'), h('button', { className: 'primary', onclick: signIn }, 'Sign in')),
        note && h('p', {}, note),
        ...(songs.length ? songs.map((t) => Object.assign(entry(t), { className: 'entry Recent' })) : []));
    }, ctx);
    return () => host.remove();
  },
};

export const nowPlayingSidebar: Plugin = {
  ...common,
  id: 'now-playing-sidebar',
  name: 'Now Playing Sidebar',
  description: 'Artwork, live lyrics and the next song down the right side.',
  resources: 'Low',
  permissions: ['Change how pages look', 'See the queue', 'Look up lyrics (uses your Lyrics settings)'],
  options: [{ key: 'lyrics', label: 'Show lyrics', type: 'toggle', default: true }],
  start(ctx) {
    const { host, shadow } = glassHost('byco-now');
    const art = h('button', { className: 'cover', 'aria-label': 'Open the song’s page', onclick: () => { shell.close(); openPlayerPage(); } });
    const title = h('strong', {});
    const artist = h('p', {});
    const from = h('strong', {});
    const words = h('div', { className: 'card words' });
    const next = h('div', { className: 'card' });
    shadow.append(h('aside', { className: 'side right', 'aria-label': 'Now playing' },
      h('div', { className: 'card' }, from), art, h('div', { className: 'card name' }, title, artist), words, next));
    words.hidden = !ctx.option<boolean>('lyrics');

    // The song's own page shows all of this already, so step aside for it.
    const layout = document.querySelector('ytmusic-app-layout');
    let open: AbortController | null = null;
    const place = () => {
      const visible = !!song() && !layout?.hasAttribute('player-page-open') && !root().classList.contains('byco-hidden');
      if (visible === !!open) return;
      open?.abort();
      open = null;
      words.replaceChildren();
      root().classList.toggle('byco-right', visible);
      if (!visible) return host.remove();
      open = new AbortController();
      document.body.append(host);
      if (!words.hidden) words.append(lyricsView(open.signal, () => shell.show('lyrics')));
    };
    const seen = new MutationObserver(place);
    if (layout) seen.observe(layout, { attributeFilter: ['player-page-open'] });
    seen.observe(root(), { attributeFilter: ['class'] });
    onSong((q) => {
      const s = song();
      title.textContent = q.now?.title || s?.title || '';
      artist.textContent = q.now?.artist || s?.artist || '';
      from.textContent = document.querySelector('ytmusic-queue-header-renderer .subtitle')?.textContent?.trim() || 'Now playing';
      art.replaceChildren(picture(q.now?.art ?? ''));
      next.hidden = !q.next;
      if (q.next) next.replaceChildren(h('strong', {}, 'Next in queue'), nextButton(q.next));
      place();
    }, ctx.signal);
    return () => { seen.disconnect(); open?.abort(); host.remove(); root().classList.remove('byco-right'); };
  },
};

const nextButton = (s: { title: string; artist: string; art: string }) =>
  h('button', { className: 'entry', title: `Play ${s.title} now`, onclick: () => command('next') },
    picture(s.art), h('span', {}, h('strong', {}, s.title), h('small', {}, s.artist)));

export const compactPlayer: Plugin = {
  ...common,
  id: 'compact-player',
  name: 'Compact Player',
  description: 'A shorter player bar, centred at the bottom. Leaves out the captions button.',
  resources: 'None',
  permissions: ['Change how pages look'],
  options: [{ key: 'width', label: 'Width', type: 'range', min: 840, max: 1400, step: 20, default: 900, unit: ' px' }],
  start(ctx) {
    onClass('byco-compact', ctx.signal);
    this.update!(ctx);
    return () => root().style.removeProperty('--byco-bar');
  },
  update(ctx) { root().style.setProperty('--byco-bar', `${ctx.option<number>('width')}px`); },
};

export const nextSongPreview: Plugin = {
  ...common,
  id: 'next-song-preview',
  name: 'Next Song Preview',
  description: 'A small card above the player with the next song. Click it to skip ahead.',
  resources: 'Very low',
  permissions: ['Change how pages look', 'See the queue'],
  options: [{ key: 'late', label: 'Only in the last 30 seconds', type: 'toggle', default: false }],
  start(ctx) {
    const { host, shadow } = glassHost('byco-next');
    const card = h('div', { className: 'next-card', hidden: true });
    shadow.append(card);
    document.body.append(host);
    let has = false;
    const place = () => {
      const v = media();
      card.hidden = !has || (ctx.option<boolean>('late') && !(v && v.duration - v.currentTime <= 30));
      root().classList.toggle('byco-next', !card.hidden);
    };
    onSong((q) => {
      has = !!q.next;
      if (q.next) card.replaceChildren(nextButton(q.next));
      place();
    }, ctx.signal);
    if (ctx.option<boolean>('late')) onMedia(['timeupdate'], place, ctx.signal);
    return () => { host.remove(); root().classList.remove('byco-next'); };
  },
};

export const albumColours: Plugin = {
  ...common,
  id: 'album-colours',
  name: 'Album Colours',
  description: 'Tunepane’s accent and backdrop take their colours from each song’s artwork. Your theme isn’t changed.',
  compatibility: 'Every theme',
  resources: 'Very low',
  permissions: ['See the artwork', 'Change colours'],
  options: [],
  start(ctx) {
    onArt(120, (src) => void coloursOf(src).then((c) => { if (c && !ctx.signal.aborted) borrowColours(c); }), ctx.signal);
    return () => borrowColours(null);
  },
};

export const LAYOUT: readonly Plugin[] = [hideRecommendations, librarySidebar, nowPlayingSidebar, compactPlayer, nextSongPreview, albumColours];
