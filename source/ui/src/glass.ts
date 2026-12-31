import { h } from './dom';
import css from './shell.css';
import { customCss } from './theme/apply';

/** An element with Tunepane's styles, kept apart from YouTube Music's. */
export function glassHost(id: string): { host: HTMLElement; shadow: ShadowRoot } {
  const host = h('div', { id });
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = css;
  shadow.append(style);
  shadow.adoptedStyleSheets.push(customCss);
  return { host, shadow };
}
