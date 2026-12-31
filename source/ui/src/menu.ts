import { h } from './dom';
import { glassHost } from './glass';

/** A small menu at a point on the page. Closes on Escape, a click elsewhere, or a choice. */
export function openMenu(label: string, x: number, y: number, build: (item: (label: string, act: () => void) => HTMLButtonElement, close: () => void) => (Node | string | false | null | undefined)[]): HTMLElement {
  document.getElementById('byco-menu')?.remove();
  const { host, shadow } = glassHost('byco-menu');
  const done = new AbortController();
  const close = () => { done.abort(); host.remove(); };
  const item = (text: string, act: () => void) => h('button', { role: 'menuitem', onclick: () => { close(); act(); } }, text);
  const box = h('div', { className: 'menu', role: 'menu', 'aria-label': label }, ...build(item, close));
  shadow.append(box);
  document.body.append(host);
  box.style.left = `${Math.max(8, Math.min(x, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${Math.max(8, Math.min(y, innerHeight - box.offsetHeight - 8))}px`;
  box.querySelector('button')?.focus({ preventScroll: true });
  const on = { signal: done.signal, capture: true };
  window.addEventListener('pointerdown', (p) => { if (!p.composedPath().includes(box)) close(); }, on);
  window.addEventListener('keydown', (k) => {
    if (k.key === 'Escape') { k.stopPropagation(); close(); }
    if (k.key !== 'ArrowDown' && k.key !== 'ArrowUp') return;
    k.preventDefault();
    const now = shadow.activeElement;
    ((k.key === 'ArrowDown' ? now?.nextElementSibling : now?.previousElementSibling) as HTMLElement | null)?.focus();
  }, on);
  window.addEventListener('resize', close, on);
  window.addEventListener('wheel', (w) => { if (!w.composedPath().includes(box)) close(); }, on);
  // Buttons losing focus pass through here as well. Only the window itself counts.
  window.addEventListener('blur', (b) => { if (b.target === window) close(); }, on);
  return box;
}
