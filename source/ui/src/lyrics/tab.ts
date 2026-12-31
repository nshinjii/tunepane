// Puts Tunepane's lyrics in the Lyrics tab of the song's own page.
import { glassHost } from '../glass';
import { lyricsView } from './view';

const tabs = () => [...document.querySelectorAll<HTMLElement>('ytmusic-player-page #side-panel tp-yt-paper-tab')];
/** Up next, Lyrics, Comments, Related: the same order in every language. */
const LYRICS = 1;

export function mountLyricsTab(openSettings: () => void): void {
  const panel = document.querySelector<HTMLElement>('ytmusic-player-page #side-panel');
  const layout = document.querySelector('ytmusic-app-layout');
  const renderer = panel?.querySelector('ytmusic-tab-renderer');
  if (!panel || !layout || !renderer) return void setTimeout(mountLyricsTab, 500, openSettings);

  const { host, shadow } = glassHost('byco-lyrics');
  panel.append(host);

  let open: AbortController | null = null;
  let disabled = false; // YouTube has no lyrics page for this song, but Tunepane may still find some.

  const update = () => {
    const chosen = disabled || renderer.getAttribute('page-type') === 'MUSIC_PAGE_TYPE_TRACK_LYRICS';
    const visible = chosen && layout.hasAttribute('player-page-open') && !document.documentElement.classList.contains('byco-page');
    panel.classList.toggle('byco-lyrics-open', chosen);
    host.hidden = !chosen;
    if (visible === !!open) return;
    open?.abort();
    open = null;
    shadow.querySelector('.lyrics')?.remove();
    if (!visible) return;
    open = new AbortController();
    shadow.append(lyricsView(open.signal, openSettings));
  };
  panel.addEventListener('click', (e) => {
    const tab = (e.target as Element).closest<HTMLElement>('tp-yt-paper-tab');
    if (!tab) return;
    disabled = tabs().indexOf(tab) === LYRICS && tab.hasAttribute('disabled');
    update();
  }, true);
  new MutationObserver(update).observe(renderer, { attributeFilter: ['page-type'] });
  new MutationObserver(update).observe(layout, { attributeFilter: ['player-page-open'] });
  new MutationObserver(update).observe(document.documentElement, { attributeFilter: ['class'] });
  update();
}
