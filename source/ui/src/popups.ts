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
