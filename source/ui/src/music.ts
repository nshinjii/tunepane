// Moving around YouTube Music with its own router, so playback never stops.
export type MusicPage = 'home' | 'explore' | 'library';

const PAGES: Record<MusicPage, { id: string; path: string }> = {
  home: { id: 'FEmusic_home', path: '/' },
  explore: { id: 'FEmusic_explore', path: '/explore' },
  library: { id: 'FEmusic_library_landing', path: '/library' },
};

interface GuideEntry extends HTMLElement {
  data?: { navigationEndpoint?: { browseEndpoint?: { browseId?: string } } };
}

export function go(page: MusicPage): void {
  const { id, path } = PAGES[page];
  for (const entry of document.querySelectorAll<GuideEntry>('ytmusic-guide-entry-renderer')) {
    if (entry.data?.navigationEndpoint?.browseEndpoint?.browseId === id) {
      (entry.querySelector<HTMLElement>('tp-yt-paper-item') ?? entry).click();
      return;
    }
  }
  location.assign(path); // Only if YouTube changes its menu: works, but restarts playback.
}

export function currentPage(): MusicPage | null {
  const p = location.pathname;
  if (p === '/') return 'home';
  if (p.startsWith('/explore')) return 'explore';
  if (p.startsWith('/library')) return 'library';
  return null;
}

const followers = new Set<() => void>();

/** Calls `f` after every in-page navigation. */
export function onNavigate(f: () => void, signal?: AbortSignal): void {
  watch();
  followers.add(f);
  signal?.addEventListener('abort', () => followers.delete(f));
}

let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  const tell = () => followers.forEach((f) => f());
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = history[name];
    history[name] = function (this: History, ...args: Parameters<History['pushState']>) {
      const before = location.href;
      original.apply(this, args);
      if (location.href !== before) queueMicrotask(tell);
    };
  }
  window.addEventListener('popstate', tell);
}
