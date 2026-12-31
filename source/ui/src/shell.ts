import { signedIn } from './account';
import { h, icon } from './dom';
import { currentPage, go, onNavigate, type MusicPage } from './music';
import { PAGES, type Section } from './pages/index';
import { loaded } from './player';
import css from './shell.css';
import { pastePlaylist, playlistIn } from './pages/share';
import { shell as link } from './shell-link';
import { customCss } from './theme/apply';
import { mountLyricsTab } from './lyrics/tab';
import { openLyrics } from './visuals/stage';

type Item =
  | { kind: 'music'; id: MusicPage; label: string; icon: string }
  | { kind: 'byco'; id: Section; label: string; icon: string };

const ITEMS: Item[] = [
  { kind: 'music', id: 'home', label: 'Home', icon: 'M12 3 3 10.2V21h6.5v-6h5v6H21V10.2L12 3Z' },
  { kind: 'music', id: 'explore', label: 'Explore', icon: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm2.2 12.2L6.5 17.5l3.3-7.7 7.7-3.3-3.3 7.7Z' },
  { kind: 'music', id: 'library', label: 'Library', icon: 'M4 4h2v16H4V4Zm4 0h2v16H8V4Zm4.7.6 1.9-.7 5.6 15.5-1.9.7L12.7 4.6Z' },
  { kind: 'byco', id: 'plugins', label: 'Plugins', icon: 'M9 2v5H6v5a6 6 0 0 0 5 5.9V22h2v-4.1a6 6 0 0 0 5-5.9V7h-3V2h-2v5h-2V2H9Z' },
  { kind: 'byco', id: 'themes', label: 'Themes', icon: 'M12 2a10 10 0 0 0 0 20c1.4 0 2-1 2-2 0-1.3-1-1.5-1-2.500s.8-1.5 2-1.500h2a5 5 0 0 0 5-5c0-5-4.5-9-10-9ZM6.5 12.500a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm3.5-5a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3Z' },
  { kind: 'byco', id: 'marketplace', label: 'Marketplace', icon: 'M4 4h16l1.5 6H20v10H4V10H2.500L4 4Zm2 6v8h5v-5h4v5h3v-8H6Z' },
  { kind: 'byco', id: 'lyrics', label: 'Lyrics', icon: 'M4 5h16v2H4V5Zm0 4h10v2H4V9Zm0 4h16v2H4v-2Zm0 4h10v2H4v-2Z' },
  { kind: 'byco', id: 'visualizers', label: 'Visualizers', icon: 'M4 10h2v4H4v-4Zm4-4h2v12H8V6Zm4 2h2v8h-2V8Zm4-5h2v18h-2V3Zm4 7h2v4h-2v-4Z' },
  { kind: 'byco', id: 'performance', label: 'Performance', icon: 'M12 4a10 10 0 0 0-8.7 15h17.400A10 10 0 0 0 12 4Zm1.4 11.400a2 2 0 0 1-2.8-2.800L17 8l-3.6 7.400Z' },
  { kind: 'byco', id: 'account', label: 'Account', icon: 'M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4 0-8 2-8 5v2h16v-2c0-3-4-5-8-5Z' },
  { kind: 'byco', id: 'settings', label: 'Settings', icon: 'M4 6h9.200a3 3 0 0 1 5.6 0H20v2h-1.200a3 3 0 0 1-5.6 0H4V6Zm0 10h1.200a3 3 0 0 1 5.6 0H20v2h-9.200a3 3 0 0 1-5.6 0H4v-2Z' },
  { kind: 'byco', id: 'share', label: 'Playlists', icon: 'M3 5h12v2H3V5Zm0 5h12v2H3v-2Zm0 5h8v2H3v-2Zm14-3h2v3h3v2h-3v3h-2v-3h-3v-2h3v-3Z' },
  { kind: 'byco', id: 'stats', label: 'Stats', icon: 'M4 3h2v16h15v2H4V3Zm5 8h3v6H9v-6Zm5-5h3v11h-3V6Zm5 7h3v4h-3v-4Z' },
];

export interface Shell {
  root: HTMLElement;
  /** Shows a short message at the bottom of the window. */
  notify(text: string): void;
}

export function createShell(): Shell {
  const root = h('div', { id: 'byco' });
  const shadow = root.attachShadow({ mode: 'open' });
  const panel = h('main', { className: 'panel', hidden: true, tabIndex: -1 });
  const toast = h('div', { className: 'toast', role: 'status', hidden: true });
  let open: Section | null = null;
  let page: AbortController | null = null;

  const buttons = new Map(ITEMS.map((item) => {
    const b = h('button', { title: item.label, 'data-id': item.id }, icon(item.icon), h('span', {}, item.label));
    b.addEventListener('click', () => {
      if (item.kind === 'byco') {
        // Without a song there's nothing to show, so its page explains and has the settings.
        if (item.id === 'lyrics' && loaded()) return link.lyrics();
        return show(item.id);
      }
      // YouTube Music's library is empty without an account. Yours isn't.
      if (item.id === 'library' && !signedIn()) return show('mine');
      close();
      if (currentPage() !== item.id) go(item.id);
      else if (document.querySelector('ytmusic-app-layout[player-page-open]')) go(item.id);
      mark();
    });
    return [item, b] as const;
  }));
  const pick = (folder: boolean) => [...buttons].filter(([item]) => (item.kind === 'byco' && item.id !== 'lyrics') === folder).map(([, b]) => b);
  // Everything that isn't music lives in one folder, behind one button.
  const folder = h('div', { className: 'folder', id: 'folder', hidden: true }, ...pick(true));
  const tools = h('button', { className: 'tools', title: 'Plugins and settings', 'aria-label': 'Plugins and settings', 'aria-controls': 'folder', 'aria-expanded': 'false', onclick: () => unfold(!!folder.hidden) },
    icon('M10 3a2.500 2.500 0 0 1 5 0v1h4a1 1 0 0 1 1 1v4.500h-1a2.500 2.500 0 0 0 0 5h1V20a1 1 0 0 1-1 1h-4.500v-1a2.500 2.500 0 0 0-5 0v1H5a1 1 0 0 1-1-1v-4.500h1a2.500 2.500 0 0 0 0-5H4V5a1 1 0 0 1 1-1h5V3Z'));
  const step = (label: string, path: string, by: number) => h('button', { className: 'step', title: label, 'aria-label': label, onclick: () => { close(); history.go(by); } }, icon(path));
  const nav = h('nav', { 'aria-label': 'Tunepane' }, step('Back', 'M15.500 4 7.500 12l8 8 1.400-1.400L10.300 12l6.600-6.600L15.500 4Z', -1), step('Forward', 'm8.500 4-1.400 1.400 6.600 6.600-6.600 6.600L8.500 20l8-8-8-8Z', 1), tools, ...pick(false));

  function unfold(on: boolean): void {
    folder.hidden = !on;
    tools.setAttribute('aria-expanded', String(on));
    if (on) folder.querySelector<HTMLElement>('[aria-current], button')?.focus({ preventScroll: true });
  }
  window.addEventListener('pointerdown', (e) => {
    if (!folder.hidden && !e.composedPath().some((x) => x === folder || x === tools)) unfold(false);
  }, true);
  folder.addEventListener('click', () => unfold(false));
  folder.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    unfold(false);
    tools.focus();
  });

  function mark(): void {
    const here = currentPage();
    for (const [item, b] of buttons) {
      const on = open ? item.id === open || (item.id === 'library' && (open === 'mine' || open === 'playlist')) : item.id === here;
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    }
    tools.toggleAttribute('data-here', !!open && !['lyrics', 'mine', 'playlist'].includes(open));
  }
  function show(id: Section): void {
    page?.abort();
    page = new AbortController();
    open = id;
    panel.replaceChildren(PAGES[id](page.signal));
    panel.hidden = false;
    toast.hidden = true; // It could be over a button here.
    document.documentElement.classList.add('byco-page');
    panel.scrollTop = 0;
    panel.focus({ preventScroll: true });
    mark();
  }
  function close(): void {
    page?.abort();
    page = null;
    open = null;
    panel.hidden = true;
    document.documentElement.classList.remove('byco-page');
    panel.replaceChildren();
    mark();
  }

  // Searching or opening something in the music page closes the Tunepane page on top of it.
  onNavigate(() => { if (open) close(); else mark(); });

  // Fullscreen video covers everything, menu included.
  document.addEventListener('fullscreenchange', () => { nav.hidden = !!document.fullscreenElement; });

  const style = document.createElement('style');
  style.textContent = css;
  shadow.append(style, nav, folder, panel, toast);
  shadow.adoptedStyleSheets.push(customCss);
  Object.assign(link, { show, close, lyrics: () => { close(); openLyrics(); } });
  mountLyricsTab(() => show('lyrics'));
  mark();

  let timer = 0;
  const notify = (text: string) => {
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(timer);
    timer = window.setTimeout(() => { toast.hidden = true; }, 6000);
  };
  link.notify = notify;
  // Ctrl+V with a playlist copied, anywhere that isn't for typing.
  window.addEventListener('paste', (e) => {
    const at = e.composedPath()[0];
    if (at instanceof HTMLElement && (at.isContentEditable || at.matches('input, textarea'))) return;
    const text = e.clipboardData?.getData('text/plain') ?? '';
    if (!playlistIn(text)) return;
    e.preventDefault();
    pastePlaylist(text);
  });
  return { root, notify };
}
