// The mini player: Tunepane's own window made small, on top of everything, with lyrics if there's room.
import { onArt } from '../art';
import { h, icon } from '../dom';
import { glassHost } from '../glass';
import { lyricsView } from '../lyrics/view';
import { command, media, onMedia, onSong, song, type Command } from '../player';
import { shell } from '../shell-link';
import { native } from '../store';
import { closeStage, ICONS } from './stage';

let open: AbortController | null = null;

export function toggleMini(): void {
  if (open) return open.abort();
  closeStage();
  const running = new AbortController();
  open = running;
  const { signal } = running;
  const { host, shadow } = glassHost('byco-mini');
  const art = h('img', { alt: '', draggable: false });
  const title = h('strong', {});
  const artist = h('small', {});
  const button = (label: string, path: string, c: Command) => h('button', { 'aria-label': label, title: label, onclick: () => command(c) }, icon(path));
  const play = button('Play or pause', ICONS.play, 'toggle');
  const bar = h('i', {}, h('b', {}));
  const back = h('button', { 'aria-label': 'Back to the full window', title: 'Back to the full window', onclick: toggleMini }, icon('M4 4h7v2H7.400l4.300 4.300-1.400 1.400L6 7.400V11H4V4Zm9 14h3.600l-4.300-4.300 1.400-1.400 4.300 4.300V13h2v7h-7v-2Z'));
  const box = h('section', { className: 'mini', 'aria-label': 'Mini player' },
    h('div', { className: 'line-one' }, art, h('div', { className: 'names' }, title, artist),
      button('Previous', ICONS.previous, 'previous'), play, button('Next', ICONS.next, 'next'), back), bar,
    h('div', { className: 'words' }, lyricsView(signal, () => { toggleMini(); shell.show('lyrics'); })));
  shadow.append(box);
  onArt(120, (src) => { art.src = src; }, signal);
  onSong((q) => {
    title.textContent = q.now?.title || song()?.title || 'Nothing is playing';
    artist.textContent = q.now?.artist || song()?.artist || '';
  }, signal, true);
  const state = () => {
    const v = media();
    play.replaceChildren(icon(v?.paused === false ? ICONS.pause : ICONS.play));
    bar.style.setProperty('--at', `${v?.duration ? (v.currentTime / v.duration) * 100 : 0}%`);
  };
  onMedia(['play', 'pause', 'playing', 'timeupdate'], state, signal);
  state();
  // There's no title bar, so anywhere that isn't a button or a lyric moves the window.
  box.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && !(e.target as Element).closest('button, .lines')) void native.miniDrag();
  });
  box.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('button, .lines')) toggleMini(); });

  shell.close();
  const root = document.documentElement;
  root.classList.add('byco-stage');
  document.body.append(host);
  void native.miniSet(true);
  signal.addEventListener('abort', () => {
    open = null;
    root.classList.remove('byco-stage');
    host.remove();
    void native.miniSet(false);
  });
}

/** Ctrl+Shift+M. */
export function mountMiniKey(): void {
  window.addEventListener('keydown', (e) => {
    if (!e.ctrlKey || !e.shiftKey || e.code !== 'KeyM') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toggleMini();
  }, true);
}
