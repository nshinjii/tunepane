import { h } from '../dom';
import { onArt } from '../art';
import { loadWallpaper } from './wallpaper';
import { isScene, startScene } from './scene';
import type { Backdrop } from './theme';
import { loadVideo } from './video';

let layer: HTMLElement | null = null;
let shown = '';
let running = new AbortController();
let latest: Backdrop;
let still = false;

/** Draws the background behind the app. Does nothing unless something changed. */
export function showBackdrop(b: Backdrop, lowRam: boolean, onError: (m: string) => void): void {
  const root = document.documentElement;
  latest = b;
  still = lowRam;
  const on = b.kind !== 'none' && !(b.kind === 'image' && !b.image) && !(b.kind === 'video' && !b.video) && !(lowRam && (b.kind === 'album' || b.kind === 'video'));
  root.classList.toggle('byco-backdrop', on);
  if (!on) {
    move(false);
    running.abort();
    layer?.remove();
    layer = null;
    shown = '';
    return;
  }
  layer ??= h('div', { id: 'byco-bg', 'aria-hidden': 'true' });
  if (!layer.isConnected) document.body.prepend(layer);

  const vars: Record<string, string> = {
    '--bg-1': b.colors[0], '--bg-2': b.colors[1], '--bg-3': b.colors[2],
    '--bg-opacity': String(b.opacity / 100), '--bg-blur': `${b.blur}px`, '--bg-zoom': String(b.zoom / 100),
    '--bg-time': `${64 - b.speed * 0.56}s`,
  };
  for (const [name, value] of Object.entries(vars)) layer.style.setProperty(name, value);

  // Colours and sliders only change the values above. Rebuild for a new kind or picture.
  move(b.speed > 0 && !lowRam && (b.kind === 'gradient' || b.kind === 'aurora'));
  const key = `${b.kind} ${b.kind === 'image' ? b.image : b.kind === 'video' ? b.video : ''}`;
  if (key === shown) return;
  shown = key;
  running.abort();
  running = new AbortController();
  const { signal } = running;
  layer.replaceChildren();
  layer.classList.toggle('album', b.kind === 'album');
  if (b.kind === 'gradient') layer.append(h('div', { className: 'gradient' }));
  else if (b.kind === 'aurora') layer.append(...[1, 2, 3].map(() => h('div', { className: 'blob' })));
  else if (isScene(b.kind)) {
    const canvas = h('canvas', { className: 'scene' });
    layer.append(canvas);
    try { startScene(canvas, b.kind, () => latest, () => still || matchMedia('(prefers-reduced-motion: reduce)').matches, signal); }
    catch (e) { onError((e as Error).message); }
  }
  else if (b.kind === 'video') {
    loadVideo(b.video!).then((v) => { if (!signal.aborted) play(v, signal); })
      .catch((e: unknown) => { if (!signal.aborted) onError(String(e)); });
  }
  else if (b.kind === 'album') {
    layer.append(h('div', { className: 'light' }));
    followAlbum(signal);
  }
  else {
    loadWallpaper(b.image!).then((url) => (signal.aborted ? undefined : swapPicture(url, signal)))
      .catch((e: unknown) => { if (!signal.aborted) onError(String(e)); });
  }
}

/**
 * The backdrop drifts a few pixels a second, so 8 steps a second look smooth. Left to
 * itself the browser would redraw the whole window 60 times a second for it.
 * It waits while you use another app, which is how music mostly plays.
 */
const STEP = 1000 / 8;
let timer = 0;
let seconds = 0;

function move(on: boolean): void {
  layer?.classList.toggle('moving', on);
  if (on === !!timer) return;
  clearInterval(timer);
  timer = on ? window.setInterval(() => {
    if (document.hidden || !document.hasFocus() || document.documentElement.classList.contains('byco-hidden')) return;
    // Through CSS, because YouTube Music replaces the browser's own animation functions.
    seconds += STEP / 1000;
    layer?.style.setProperty('--bg-at', `${-seconds}s`);
  }, STEP) : 0;
}

function followAlbum(signal: AbortSignal): void {
  // It's blurred, so a small copy looks the same and takes less memory.
  onArt(120, (src) => {
    document.documentElement.style.setProperty('--b-art', `url(${JSON.stringify(src)})`);
    swapPicture(src, signal);
  }, signal);
}

function play({ url, gif }: { url: string; gif: boolean }, signal: AbortSignal): void {
  if (gif) return swapPicture(url, signal);
  // Kept apart from the page, so nothing mistakes it for YouTube Music's own player.
  const holder = h('div', { className: 'film' });
  const video = h('video', { muted: true, loop: true, playsInline: true, src: url });
  Object.assign(video.style, { width: '100%', height: '100%', objectFit: 'cover' });
  holder.attachShadow({ mode: 'closed' }).append(video);
  layer?.replaceChildren(holder);
  const check = () => {
    if (document.hasFocus() && !document.hidden) void video.play().catch(() => {});
    else video.pause();
  };
  check();
  for (const e of ['focus', 'blur']) window.addEventListener(e, check, { signal });
  document.addEventListener('visibilitychange', check, { signal });
  signal.addEventListener('abort', () => { video.pause(); video.removeAttribute('src'); video.load(); });
}

function swapPicture(src: string, signal: AbortSignal): void {
  const img = h('img', { alt: '' });
  img.addEventListener('load', () => {
    if (signal.aborted || !layer) return;
    const old = [...layer.children];
    layer.append(img);
    setTimeout(() => old.forEach((e) => e.remove()), 900);
  });
  img.src = src;
}
