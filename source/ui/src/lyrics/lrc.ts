export interface Word { text: string; start: number; end: number }
export interface Line { start: number; end: number; text: string; words: Word[] }

const stamp = (m: string, s: string) => Number(m) * 60 + Number(s.replace(':', '.'));

/** Reads timed lyrics (LRC), with word times too if the file has them. */
export function parseLrc(lrc: string): Line[] {
  const shift = Number(/^\[offset:\s*([+-]?\d+)\s*\]/im.exec(lrc)?.[1] ?? 0) / 1000;
  const found: { start: number; raw: string }[] = [];
  for (const row of lrc.split(/\r?\n/)) {
    const tags = /^(\s*\[\d+:\d+(?:[.:]\d+)?\])+/.exec(row)?.[0];
    if (!tags) continue;
    for (const [, m, s] of tags.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)) {
      found.push({ start: Math.max(0, stamp(m!, s!) - shift), raw: row.slice(tags.length) });
    }
  }
  found.sort((a, b) => a.start - b.start);
  return found.map(({ start, raw }, i) => {
    const next = found[i + 1]?.start ?? start + 6;
    const timed = [...raw.matchAll(/<(\d+):(\d+(?:[.:]\d+)?)>([^<]*)/g)]
      .map(([, m, s, text]) => ({ start: stamp(m!, s!) - shift, text: text! }));
    const text = raw.replace(/<\d+:\d+(?:[.:]\d+)?>/g, '').replace(/\s+/g, ' ').trim();
    const words = timed.some((w) => w.text.trim())
      ? timed.map((w, k) => ({ text: w.text, start: w.start, end: timed[k + 1]?.start ?? next })).filter((w) => w.text.trim())
      : estimate(text, start, next);
    return { start, end: next, text, words };
  });
}

/** Most files only time whole lines. Longer words get a longer share of the line. */
function estimate(text: string, start: number, next: number): Word[] {
  if (!text) return [];
  const parts = text.split(' ');
  const weight = (w: string) => w.length + 2;
  const total = parts.reduce((n, w) => n + weight(w), 0);
  // Singers rarely stretch a line across a long gap before the next one.
  const span = Math.min((next - start) * 0.92, total * 0.17);
  let at = start;
  return parts.map((w, i) => {
    const from = at;
    at += (weight(w) / total) * span;
    return { text: i < parts.length - 1 ? `${w} ` : w, start: from, end: at };
  });
}

/** Index of the line being sung, or -1 before the first. */
export function lineAt(lines: readonly Line[], time: number): number {
  let low = 0;
  let high = lines.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (lines[mid]!.start <= time) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}
