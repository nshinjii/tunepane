import { h } from './dom';

/** Dark on white with a margin, whatever the theme: cameras need that. */
export function drawQr(code: boolean[][], label: string): HTMLCanvasElement {
  const [edge, dot] = [4, 5];
  const side = (code.length + edge * 2) * dot;
  const canvas = h('canvas', { width: side, height: side, role: 'img', 'aria-label': label });
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, side, side);
  g.fillStyle = '#000';
  code.forEach((row, y) => row.forEach((dark, x) => { if (dark) g.fillRect((x + edge) * dot, (y + edge) * dot, dot, dot); }));
  return canvas;
}
