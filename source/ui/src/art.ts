// The artwork of the song that's playing, and its colours.
import { onMedia } from './player';

export type Colours = [string, string, string];

/** A copy of the current artwork at least `size` pixels wide, if there is one. */
export function artwork(size: number): string {
  const all = navigator.mediaSession?.metadata?.artwork ?? [];
  const src = (all.find((a) => parseInt(a.sizes ?? '') >= size) ?? all[all.length - 1])?.src ?? '';
  return src.startsWith('https://') ? src : '';
}

/** Calls `f` now and whenever the artwork changes. */
export function onArt(size: number, f: (src: string) => void, signal: AbortSignal): void {
  let last = '';
  const update = () => {
    const src = artwork(size);
    if (signal.aborted || !src || src === last) return;
    last = src;
    f(src);
  };
  update();
  // YouTube Music sets the artwork just after the song starts.
  onMedia(['loadeddata', 'playing'], () => { update(); setTimeout(update, 1200); }, signal);
}

/** Three colours that stand out in a picture, the strongest first. Null if it can't be read. */
export async function coloursOf(src: string): Promise<Colours | null> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = src;
  try { await img.decode(); } catch { return null; }
  const side = 40;
  const g = new OffscreenCanvas(side, side).getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, side, side);
  const { data } = g.getImageData(0, 0, side, side);
  // Sorted into 12 hues, plus one for greys.
  const groups = Array.from({ length: 13 }, () => ({ weight: 0, h: 0, s: 0, l: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const [hue, s, l] = toHsl(data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255);
    const grey = s < 0.16 || l < 0.08 || l > 0.94;
    const group = groups[grey ? 12 : Math.floor(hue / 30) % 12]!;
    // Greys only win if there's hardly anything else.
    const weight = grey ? 0.04 : s * (1 - Math.abs(2 * l - 1)) + 0.05;
    group.weight += weight;
    group.h += hue * weight;
    group.s += s * weight;
    group.l += l * weight;
  }
  const best = groups.map((x, i) => ({ grey: i === 12, weight: x.weight, h: x.h / x.weight, s: x.s / x.weight, l: x.l / x.weight }))
    .filter((x) => x.weight > 0).sort((a, b) => b.weight - a.weight);
  const first = best[0];
  if (!first) return null;
  const strong = best.filter((x) => x.weight > first.weight * 0.12).slice(0, 3);
  const pick = (i: number) => strong[i] ?? { ...first, h: first.h + (i === 1 ? 24 : -24) };
  const tidy = (c: { grey: boolean; h: number; s: number; l: number }, l: number) =>
    toHex(c.h, c.grey ? Math.min(c.s, 0.08) : Math.min(0.85, Math.max(0.45, c.s)), l);
  return [
    tidy(first, first.grey ? 0.72 : Math.min(0.62, Math.max(0.46, first.l))),
    tidy(pick(1), 0.36),
    tidy(pick(2), 0.44),
  ];
}

function toHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const l = max - d / 2;
  if (!d) return [0, 0, l];
  const hue = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [hue * 60, d / (1 - Math.abs(2 * l - 1) || 1), l];
}

function toHex(hue: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + (hue + 360) / 30) % 12;
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
