import { h } from '../dom';
import { findLyrics, type Lyrics } from './find';
import { lineAt, type Line } from './lrc';
import { LYRICS } from './options';
import { advert, media, onMedia, song, type Song } from '../player';
import { plugins as manager } from '../plugins/manager';
import { shell } from '../shell-link';
import { store } from '../store';

// All of this runs only while the song's Lyrics tab is open.
export function lyricsView(signal: AbortSignal, openSettings: () => void): HTMLElement {
  const title = h('strong', {}, '');
  const artist = h('p', {}, '');
  const credit = h('p', { className: 'credit' }, '');
  const text = h('div', { className: 'lines' });
  const full = h('button', { className: 'plain', onclick: () => shell.lyrics() }, 'Fullscreen');
  const stage = h('section', { className: 'lyrics', 'aria-label': 'Lyrics' },
    h('header', {}, h('div', {}, title, artist),
      h('button', { className: 'plain', onclick: openSettings, title: 'Lyrics settings' }, 'Settings'), full), text, credit);
  // A different size moves every line.
  document.addEventListener('fullscreenchange', () => follow(true), { signal });

  const option = <T>(key: string) => manager.value(LYRICS, key) as T;
  let current: Song | null = null;
  let lines: Line[] = [];
  let rows: HTMLElement[] = [];
  let active = -1;
  let timer = 0;
  let scrolledAt = 0;

  const message = (m: string) => { lines = []; rows = []; text.replaceChildren(h('p', { className: 'message' }, m)); };

  function style(): void {
    stage.style.setProperty('--size', `${option<number>('size')}px`);
    stage.dataset.align = option<string>('align');
    stage.dataset.colour = option<string>('colour');
    stage.classList.toggle('glow', option<boolean>('glow'));
    stage.classList.toggle('karaoke', option<boolean>('karaoke') && !store.get().lowRam);
  }

  function show(found: Lyrics): void {
    lines = [];
    rows = [];
    active = -1;
    credit.textContent = found.kind === 'none' ? '' : `Lyrics from ${found.from}`;
    if (found.kind === 'none') return message('No lyrics found for this one.');
    if (found.kind === 'instrumental') return message('This one is instrumental.');
    if (found.kind === 'plain') {
      credit.textContent += '. Not timed to the music.';
      text.replaceChildren(h('div', { className: 'plain-text' }, found.text));
      return;
    }
    // A long start gets the same three dots as any other break.
    const first = found.lines[0];
    lines = first?.words.length && first.start > 3 ? [{ start: 0, end: first.start, text: '', words: [] }, ...found.lines] : found.lines;
    rows = lines.map((l) => {
      const row = h('button', { className: 'line' }, ...(l.words.length ? l.words.map((w) => h('span', {}, w.text)) : [h('span', { className: 'dots', role: 'img', 'aria-label': 'Music' }, h('i', {}), h('i', {}), h('i', {}))]));
      row.addEventListener('click', () => {
        const v = media();
        if (v && !advert()) v.currentTime = l.start + option<number>('offset');
      });
      return row;
    });
    text.replaceChildren(...rows);
    text.scrollTop = 0;
    sync(true);
  }

  /** Marks the line being sung, then sleeps until the next one. `again` restarts its words. */
  function sync(again = false): void {
    clearTimeout(timer);
    const v = media();
    if (!v || !rows.length) return;
    // During an advert the clock belongs to the advert.
    const time = advert() ? -1 : v.currentTime - option<number>('offset');
    const now = lineAt(lines, time);
    stage.classList.toggle('paused', v.paused);
    if (now !== active || again) {
      rows[active]?.classList.remove('active');
      rows[active]?.removeAttribute('aria-current');
      active = now;
      const row = rows[now];
      if (row) {
        const rate = v.playbackRate || 1;
        lines[now]!.words.forEach((w, i) => {
          const s = (row.children[i] as HTMLElement).style;
          s.animation = 'none';
          s.setProperty('--at', `${(w.start - time) / rate}s`);
          s.setProperty('--for', `${Math.max(0.05, (w.end - w.start) / rate)}s`);
        });
        const dots = row.querySelector<HTMLElement>('.dots');
        if (dots) {
          dots.style.animation = '';
          dots.style.setProperty('--at', `${(lines[now]!.start - time) / rate}s`);
          dots.style.setProperty('--for', `${(lines[now]!.end - lines[now]!.start) / rate}s`);
          row.classList.remove('active');
        }
        void row.offsetWidth; // Restarts the animations below.
        for (const word of row.children) (word as HTMLElement).style.animation = '';
        row.classList.add('active');
        row.setAttribute('aria-current', 'true');
        follow();
      }
    }
    if (v.paused) return;
    const next = lines[now + 1];
    const wait = next && time >= 0 ? ((next.start - time) / (v.playbackRate || 1)) * 1000 : 1000;
    timer = window.setTimeout(sync, Math.min(1000, Math.max(15, wait)));
  }

  function follow(now = false): void {
    const row = rows[active];
    if (!row || (!now && Date.now() - scrolledAt < 4000)) return;
    text.scrollTo({
      top: row.offsetTop - text.clientHeight / 2 + row.clientHeight / 2,
      behavior: now || store.get().lowRam ? 'instant' : 'smooth',
    });
  }
  // Reading ahead by hand holds the scrolling for a moment.
  for (const e of ['wheel', 'touchmove', 'pointerdown']) text.addEventListener(e, () => { scrolledAt = Date.now(); }, { passive: true });

  function check(): void {
    const s = song();
    if (s?.id === current?.id && (s?.duration || 0) === (current?.duration || 0)) return;
    current = s;
    title.textContent = s?.title ?? '';
    artist.textContent = s?.artist ?? '';
    credit.textContent = '';
    if (!s) return message('Play something to see its lyrics.');
    if (!s.duration) return message('Loading…');
    load(s);
  }
  function load(s: Song): void {
    message('Looking for lyrics…');
    findLyrics(s, option<boolean>('lrclib')).then(
      (found) => { if (current === s && !signal.aborted) show(found); },
      (e: unknown) => { if (current === s && !signal.aborted) message(`Couldn’t get the lyrics. ${e instanceof Error ? e.message : ''}`); });
  }

  style();
  message('Play something to see its lyrics.');
  check();
  const poll = setInterval(check, 1000);
  onMedia(['playing', 'pause', 'seeked', 'ratechange', 'loadeddata'], () => { check(); sync(true); }, signal);
  let source = option<boolean>('lrclib');
  const unsubscribe = store.subscribe(() => {
    style();
    if (source !== option<boolean>('lrclib')) {
      source = !source;
      if (current?.duration) load(current);
    } else sync(true);
  });
  signal.addEventListener('abort', () => {
    clearInterval(poll);
    clearTimeout(timer);
    unsubscribe();
    store.flush();
  });

  return stage;
}
