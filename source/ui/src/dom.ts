type Child = Node | string | null | undefined | false;
type Props = Record<string, unknown>;

/** Creates an element. The page enforces Trusted Types, so nothing here uses innerHTML. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith('on') && typeof value === 'function') {
      e.addEventListener(key.slice(2), value as EventListener);
    } else if (key in e && key !== 'list' && !key.startsWith('aria')) {
      (e as unknown as Props)[key] = value;
    } else {
      e.setAttribute(key, String(value));
    }
  }
  e.append(...real(children));
  return e;
}

const real = (children: Child[]) => children.filter((c): c is Node | string => !!c || c === '');

/** Replaces everything inside an element. */
export function fill(e: Element, ...children: Child[]): void { e.replaceChildren(...real(children)); }

/** A cover. One that's gone from YouTube leaves the plain square behind it. */
export function cover(src = ''): HTMLElement {
  const img = src.startsWith('https://') && h('img', { src, alt: '', loading: 'lazy' });
  if (img) img.addEventListener('error', () => img.remove());
  return h('span', { className: 'art' }, img);
}

const NS = 'http://www.w3.org/2000/svg';

export function icon(paths: string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', paths);
  svg.append(p);
  return svg;
}

export function toggle(label: string, checked: boolean, onChange: (on: boolean) => void): HTMLElement {
  const b = h('button', { className: 'switch', role: 'switch', 'aria-label': label, 'aria-checked': String(checked) });
  b.addEventListener('click', () => {
    const on = b.getAttribute('aria-checked') !== 'true';
    b.setAttribute('aria-checked', String(on));
    onChange(on);
  });
  return b;
}

export function row(title: string, detail: string, control?: Node): HTMLElement {
  return h('div', { className: 'row' },
    h('div', {}, h('strong', {}, title), detail ? h('p', {}, detail) : null),
    control ?? null);
}
