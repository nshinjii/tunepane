// Now Playing: the song on its own, filling the window or the whole screen. Its lyrics layout
// is called Lyric Glass.
import { onArt } from '../art';
import { h, icon } from '../dom';
import { glassHost } from '../glass';
import { lyricsView } from '../lyrics/view';
import { signedIn } from '../account';
import { isLiked, like as likeSong } from '../own';
import { command, media, modes, onMedia, onSong, queue, seek, song, type Command } from '../player';
import { plugins } from '../plugins/manager';
import { shell } from '../shell-link';
import { VISUALS } from './options';
import { visualizer } from './view';

const LAYOUTS: Record<string, string> = { cover: 'Cover', ring: 'Ring', lyrics: 'Lyrics' };
export const ICONS = {
  previous: 'M6 5h2v14H6V5Zm3.500 7L19 5v14l-9.500-7Z',
  play: 'M7 4v16l13-8L7 4Z',
  pause: 'M6 4h4v16H6V4Zm8 0h4v16h-4V4Z',
  next: 'M16 5h2v14h-2V5ZM5 5l9.500 7L5 19V5Z',
  shuffle: 'M15 4h6v6h-2V7.400l-4.300 4.300-1.400-1.400L17.600 6H15V4ZM3 6.400 4.400 5l5.900 5.900-1.400 1.400L3 6.400Zm0 11.200L17.600 3 19 4.400 4.400 19 3 17.600Zm11.700-4.300 4.300 4.300V15h2v6h-6v-2h2.600l-4.300-4.300 1.400-1.400Z',
  repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2V7Zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4Z',
  heart: 'M12 20.500 10.600 19.200C5.600 14.700 3 12.300 3 8.900 3 6.200 5.100 4 7.800 4c1.600 0 3.200.8 4.200 2 1-1.200 2.600-2 4.200-2C18.900 4 21 6.200 21 8.900c0 3.400-2.600 5.800-7.600 10.300L12 20.500Z',
  settings: 'M4 6h9.200a3 3 0 0 1 5.600 0H20v2h-1.200a3 3 0 0 1-5.600 0H4V6Zm0 10h1.200a3 3 0 0 1 5.600 0H20v2h-9.200a3 3 0 0 1-5.600 0H4v-2Z',
  cover: 'M4 4h16v16H4V4Zm2 2v12h12V6H6Zm6 3a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z',
  mini: 'M3 5h18v14H3V5Zm2 2v10h14V7H5Zm6 4h7v5h-7v-5Z',
  full: 'M4 4h6v2H6v4H4V4Zm10 0h6v6h-2V6h-4V4ZM4 14h2v4h4v2H4v-6Zm14 0h2v6h-6v-2h4v-4Z',
  back: 'm12 15.500-7-7L6.400 7l5.600 5.600L17.600 7 19 8.500l-7 7Z',
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

let open: AbortController | null = null;

export function closeStage(): void { open?.abort(); }

/** Fills the screen, and goes when that ends. */
export function openLyrics(): void { openStage('lyrics'); }

export function openStage(only?: 'lyrics'): void {
  if (open) return;
  const running = new AbortController();
  open = running;
  const { signal } = running;
  const { host, shadow } = glassHost('byco-stage');
  const leave = !!only;

  const art = h('img', { alt: '' });
  const title = h('h1', {});
  const artist = h('p', {});
  const now = h('output', {}, '0:00');
  const total = h('output', {}, '0:00');
  const bar = h('input', { type: 'range', min: 0, max: 1, step: 'any', 'aria-label': 'Position in the song' });
  const album = h('p', { className: 'album' });
  const tool = (label: string, path: string, act: () => void, className = '') => h('button', { className: `tool ${className}`, 'aria-label': label, title: label, onclick: act }, icon(path));
  const button = (label: string, path: string, c: Command) => h('button', { 'aria-label': label, title: label, onclick: () => command(c) }, icon(path));
  const play = button('Play or pause', ICONS.play, 'toggle');
  const layouts = Object.entries(LAYOUTS).map(([id, label]) => h('button', { className: 'plain', 'data-id': id, onclick: () => choose(id) }, label));
  play.className = 'play';
  const shuffle = button('Shuffle', ICONS.shuffle, 'shuffle');
  const repeat = button('Repeat', ICONS.repeat, 'repeat');
  const like = button('Like', ICONS.heart, 'like');
  like.className = 'like';
  // Without an account, liked songs go in a playlist of your own.
  if (!signedIn()) {
    like.addEventListener('click', (e) => {
      e.stopImmediatePropagation();
      const s = song();
      const q = queue().now;
      if (s) likeSong({ id: s.id, title: q?.title || s.title, artist: q?.artist || s.artist, art: q?.art ?? '' }).then(marks, (x: unknown) => shell.notify(String(x)));
    }, true);
  }
  const full = tool('Fullscreen', ICONS.full, () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void host.requestFullscreen().catch(() => {});
  });
  const words = h('div', { className: 'words' });
  const stage = h('section', { className: 'stage', role: 'dialog', 'aria-label': 'Now Playing', tabIndex: -1 },
    h('div', { className: 'glow' }),
    h('header', {}, h('strong', { className: 'glass-only' }, 'Lyric Glass'), h('div', { className: 'switcher' }, ...layouts),
      tool('Lyrics settings', ICONS.settings, () => { closeStage(); shell.show('lyrics'); }, 'glass-only'),
      tool('Cover view', ICONS.cover, () => choose('cover'), 'glass-only'),
      tool('Mini player', ICONS.mini, () => window.__byco?.mini()), full,
      tool('Back to Tunepane', ICONS.back, closeStage)),
    h('div', { className: 'middle' },
      h('div', { className: 'song' },
        h('div', { className: 'cover-art' }, visualizer(signal, 0.68), art, like),
        h('div', { className: 'info' }, title, album, artist,
          h('div', { className: 'seek' }, now, bar, total),
          h('div', { className: 'buttons' }, shuffle, button('Previous', ICONS.previous, 'previous'), play, button('Next', ICONS.next, 'next'), repeat))),
      words),
    h('div', { className: 'floor' }, visualizer(signal)));
  shadow.append(stage);

  function choose(id: string): void {
    if (id !== only) plugins.setOption(VISUALS, 'layout', id);
    only = undefined;
    stage.dataset.layout = id;
    layouts.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === id)));
    // Lyrics are only looked up once they're wanted.
    if (id === 'lyrics' && !words.firstChild) words.append(lyricsView(signal, () => { closeStage(); shell.show('lyrics'); }));
  }
  choose(only ?? plugins.value(VISUALS, 'layout') as string);

  onArt(500, (src) => {
    art.src = src;
    stage.style.setProperty('--art', `url(${JSON.stringify(src)})`);
  }, signal);
  onSong((q) => {
    title.textContent = q.now?.title || song()?.title || 'Nothing is playing';
    artist.textContent = q.now?.artist || song()?.artist || 'Play a song to fill this screen.';
    album.textContent = navigator.mediaSession?.metadata?.album ?? '';
    marks();
  }, signal);

  function marks(): void {
    const on = modes();
    for (const [b, is] of [[shuffle, on.shuffle], [repeat, on.repeat], [like, signedIn() ? on.liked : isLiked(song()?.id ?? '')]] as const) b.setAttribute('aria-pressed', String(is));
  }
  // YouTube Music's buttons take a moment to change.
  for (const b of [shuffle, repeat, like]) b.addEventListener('click', () => { setTimeout(marks, 150); setTimeout(marks, 900); });

  let held = false;
  const progress = () => {
    const v = media();
    const length = v && Number.isFinite(v.duration) ? v.duration : 0;
    bar.disabled = !length;
    bar.max = String(length || 1);
    if (!held) bar.value = String(v?.currentTime ?? 0);
    bar.style.setProperty('--at', `${(bar.valueAsNumber / (length || 1)) * 100}%`);
    now.textContent = clock(bar.valueAsNumber);
    total.textContent = clock(length);
  };
  const state = () => { play.replaceChildren(icon(media()?.paused === false ? ICONS.pause : ICONS.play)); progress(); };
  bar.addEventListener('input', () => { held = true; progress(); });
  bar.addEventListener('change', () => { held = false; seek(bar.valueAsNumber); });
  onMedia(['timeupdate', 'durationchange', 'seeked'], progress, signal);
  onMedia(['play', 'pause', 'playing'], state, signal);
  state();

  // The pointer and buttons get out of the way when you just watch.
  let timer = 0;
  const wake = () => {
    stage.classList.remove('idle');
    clearTimeout(timer);
    timer = window.setTimeout(() => { if (!stage.querySelector(':focus-visible')) stage.classList.add('idle'); }, 3000);
  };
  for (const e of ['pointermove', 'pointerdown', 'keydown']) stage.addEventListener(e, wake);
  wake();
  // Before YouTube Music's own shortcuts see the key.
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.fullscreenElement) { e.stopImmediatePropagation(); closeStage(); }
  }, { capture: true, signal });
  document.addEventListener('fullscreenchange', () => {
    full.title = document.fullscreenElement ? 'Exit fullscreen' : 'Fullscreen';
    full.setAttribute('aria-label', full.title);
    if (!document.fullscreenElement && leave) closeStage();
  }, { signal });

  const before = document.activeElement;
  document.documentElement.classList.add('byco-stage');
  document.body.append(host);
  stage.focus({ preventScroll: true });
  if (leave) void host.requestFullscreen().catch(() => {});
  signal.addEventListener('abort', () => {
    open = null;
    clearTimeout(timer);
    if (document.fullscreenElement) void document.exitFullscreen();
    document.documentElement.classList.remove('byco-stage');
    host.remove();
    if (before instanceof HTMLElement) before.focus({ preventScroll: true });
  });
}

/** Ctrl+Shift+F opens and closes it from anywhere in Tunepane. */
export function mountStageKey(): void {
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || !e.shiftKey || e.code !== 'KeyF') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (open) closeStage();
    else openStage();
  }, true);
}
