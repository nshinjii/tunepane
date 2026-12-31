import { shell } from './shell-link';

// YouTube Music's own offers, such as a Premium trial. This presses their "No thanks", which also
// tells YouTube not to ask again for a while. Anything else that pops up is left alone.
const OFFER = 'ytmusic-mealbar-promo-renderer';

export function declineOffers(): void {
  // It takes a moment to fade out. If it's still there after that, it's pressed again.
  const pressed = new WeakMap<Element, number>();
  const decline = () => {
    for (const offer of document.querySelectorAll(OFFER)) {
      const no = offer.querySelector<HTMLElement>('.dismiss-button button');
      if (!no?.checkVisibility() || Date.now() - (pressed.get(offer) ?? 0) < 3000) continue;
      pressed.set(offer, Date.now());
      no.click();
      setTimeout(decline, 3100);
    }
  };
  const watch = () => {
    const popups = document.querySelector('ytmusic-popup-container');
    if (!popups) return void setTimeout(watch, 500);
    new MutationObserver(decline).observe(popups, { childList: true, subtree: true, attributeFilter: ['style', 'opened', 'aria-hidden'] });
    decline();
  };
  watch();
}

interface MenuItem extends HTMLElement { data?: { icon?: { iconType?: string }; badgeIcon?: object } }
/** "Stats for nerds", known by its picture because its name changes with the language. */
const isStats = (e: EventTarget): e is MenuItem => e instanceof HTMLElement && e.localName === 'ytmusic-menu-service-item-renderer' && (e as MenuItem).data?.icon?.iconType === 'INSERT_CHART_OUTLINED';

/** YouTube Music's song menu gets our look from page.css. Its stats give way to our own page. */
export function ownStats(): void {
  const tidy = () => {
    for (const item of document.querySelectorAll<MenuItem>('ytmusic-menu-service-item-download-renderer')) item.toggleAttribute('data-byco-advert', !!item.data?.badgeIcon);
    for (const item of document.querySelectorAll('ytmusic-menu-popup-renderer ytmusic-menu-service-item-renderer')) {
      const text = isStats(item) && item.querySelector('.text');
      if (text && text.textContent !== 'Stats') text.textContent = 'Stats';
    }
  };
  const watch = () => {
    const popups = document.querySelector('ytmusic-popup-container');
    if (!popups) return void setTimeout(watch, 500);
    new MutationObserver(tidy).observe(popups, { childList: true, subtree: true });
  };
  watch();
  window.addEventListener('click', (e) => {
    const item = e.composedPath().find(isStats);
    if (!item) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    item.closest<HTMLElement & { close?(): void }>('tp-yt-iron-dropdown')?.close?.();
    shell.show('stats');
  }, true);
}
