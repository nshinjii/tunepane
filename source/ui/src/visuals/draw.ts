import type { Sound } from './hear';

export interface Look { count: number; power: number; colours: readonly string[] }
type G = CanvasRenderingContext2D;
export type Draw = (g: G, w: number, h: number, s: Sound, look: Look, seconds: number) => void;

/** The loudness of bar `i` out of `n`. */
function level(s: Sound, i: number, n: number, power: number): number {
  const at = (i / Math.max(1, n - 1)) * (s.bands.length - 1);
  const a = s.bands[Math.floor(at)]!;
  const b = s.bands[Math.ceil(at)]!;
  return Math.min(1, (a + (b - a) * (at % 1)) * power);
}

export function paint(g: G, w: number, colours: readonly string[]): CanvasGradient {
  const p = g.createLinearGradient(0, 0, w, 0);
  colours.forEach((c, i) => p.addColorStop(colours.length < 2 ? 0 : i / (colours.length - 1), c));
  return p;
}

const bars = (mirrored: boolean): Draw => (g, w, h, s, { count, power, colours }) => {
  const step = w / count;
  const wide = Math.max(1, step * 0.64);
  g.fillStyle = paint(g, w, colours);
  g.beginPath();
  for (let i = 0; i < count; i++) {
    // Mirrored bars put the bass in the middle.
    const v = mirrored ? level(s, Math.abs(i - (count - 1) / 2) * 2, count, power) : level(s, i, count, power);
    const tall = Math.max(wide, v * h);
    const y = mirrored ? (h - tall) / 2 : h - tall;
    g.roundRect(i * step + (step - wide) / 2, y, wide, tall, mirrored ? wide / 2 : [wide / 2, wide / 2, 0, 0]);
  }
  g.fill();
};

const wave: Draw = (g, w, h, s, { power, colours }) => {
  g.strokeStyle = paint(g, w, colours);
  g.lineWidth = Math.max(2, h / 60);
  g.lineJoin = 'round';
  g.beginPath();
  const n = Math.min(s.wave.length, Math.ceil(w / 2));
  for (let i = 0; i < n; i++) {
    const y = h / 2 + s.wave[Math.floor((i / n) * s.wave.length)]! * power * h * 0.42;
    if (i) g.lineTo((i / (n - 1)) * w, y);
    else g.moveTo(0, y);
  }
  g.stroke();
};

const hills: Draw = (g, w, h, s, { count, power, colours }) => {
  colours.slice(0, 3).forEach((colour, layer) => {
    const n = Math.max(6, Math.round(count / 3));
    const y = (i: number) => h - level(s, (i + layer * 1.7) % n, n, power) * h * (0.95 - layer * 0.24);
    g.globalAlpha = 0.45 + layer * 0.2;
    g.fillStyle = colour;
    g.beginPath();
    g.moveTo(0, h);
    g.lineTo(0, y(0));
    for (let i = 0; i < n - 1; i++) {
      const x = (i / (n - 1)) * w;
      const next = ((i + 1) / (n - 1)) * w;
      g.bezierCurveTo((x + next) / 2, y(i), (x + next) / 2, y(i + 1), next, y(i + 1));
    }
    g.lineTo(w, h);
    g.fill();
  });
  g.globalAlpha = 1;
};

const dots: Draw = (g, w, h, s, { count, power, colours }) => {
  const step = w / count;
  const rows = Math.max(3, Math.floor(h / step));
  g.fillStyle = paint(g, w, colours);
  for (let i = 0; i < count; i++) {
    const lit = level(s, i, count, power) * rows;
    for (let r = 0; r < rows; r++) {
      g.globalAlpha = r < lit ? 1 : 0.1;
      g.beginPath();
      g.arc((i + 0.5) * step, h - (r + 0.5) * step, step * 0.3, 0, 7);
      g.fill();
    }
  }
  g.globalAlpha = 1;
};

interface Spark { x: number; y: number; vx: number; vy: number; life: number; colour: string }
const sparkle = (): Draw => {
  let all: Spark[] = [];
  let bass = 0;
  return (g, w, h, s, { count, power, colours }, seconds) => {
    // A burst on each beat, and a few for every loud note.
    const beat = s.bass - bass > 0.09;
    bass += (s.bass - bass) * 0.3;
    for (let i = 0; i < count && all.length < 500; i++) {
      const v = level(s, i, count, power);
      if (Math.random() > v * v * (beat ? 0.9 : 0.16)) continue;
      all.push({
        x: (i + Math.random()) / count * w, y: h, vx: (Math.random() - 0.5) * w * 0.05,
        vy: -h * (0.5 + v * 1.1) * (0.6 + Math.random() * 0.5), life: 1, colour: colours[i % colours.length]!,
      });
    }
    all = all.filter((p) => p.life > 0 && p.y <= h);
    for (const p of all) {
      p.x += p.vx * seconds;
      p.y += p.vy * seconds;
      p.vy += h * 0.9 * seconds;
      p.life -= seconds * 0.6;
      g.globalAlpha = Math.max(0, p.life);
      g.fillStyle = p.colour;
      g.beginPath();
      g.arc(p.x, p.y, Math.max(1.5, h / 90) * (0.5 + p.life), 0, 7);
      g.fill();
    }
    g.globalAlpha = 1;
  };
};

/** Bars around a circle that leaves `hole` of the canvas free for the artwork. */
export const ring = (hole: number): Draw => (g, w, h, s, { count, power, colours }) => {
  const r = (Math.min(w, h) / 2) * hole;
  const most = Math.min(w, h) / 2 - r;
  const n = count * 2;
  g.save();
  g.translate(w / 2, h / 2);
  g.strokeStyle = paint(g, r, colours);
  g.lineWidth = Math.max(2, ((r * 6.28) / n) * 0.55);
  g.lineCap = 'round';
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const v = level(s, i < count ? i : n - 1 - i, count, power);
    const a = (i / n) * Math.PI * 2 + Math.PI / 2;
    const from = r + g.lineWidth;
    const to = from + Math.max(1, v * (most - g.lineWidth * 2));
    g.moveTo(Math.cos(a) * from, Math.sin(a) * from);
    g.lineTo(Math.cos(a) * to, Math.sin(a) * to);
  }
  g.stroke();
  g.restore();
};

export function style(id: string): Draw {
  if (id === 'mirror') return bars(true);
  if (id === 'wave') return wave;
  if (id === 'hills') return hills;
  if (id === 'dots') return dots;
  if (id === 'sparks') return sparkle();
  return bars(false);
}
