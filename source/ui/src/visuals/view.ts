import { coloursOf, onArt, type Colours } from '../art';
import { h } from '../dom';
import { plugins } from '../plugins/manager';
import { ring, style, type Draw } from './draw';
import { frames } from './frames';
import { hear } from './hear';
import { VISUALS } from './options';

const RAINBOW = ['#ff5f6d', '#ffc371', '#4ade80', '#38bdf8', '#a78bfa', '#f472b6'];
const option = <T>(key: string) => plugins.value(VISUALS, key) as T;

/** A canvas that follows the music with the style and colours chosen on the Visualizers page. */
export function visualizer(signal: AbortSignal, hole?: number): HTMLCanvasElement {
  const canvas = h('canvas', { className: 'visual', 'aria-hidden': 'true' });
  const g = canvas.getContext('2d')!;
  const listen = hear(signal);
  let art: Colours | null = null;
  onArt(120, (src) => void coloursOf(src).then((c) => { art = c ?? art; }), signal);

  const colours = (): readonly string[] => {
    const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#ffffff';
    const pick = option<string>('colour');
    if (pick === 'rainbow') return RAINBOW;
    if (pick === 'text') return ['#ffffff'];
    if (pick === 'album' && art) return [art[0], lighter(art[1]), art[0]];
    return [css('--b-p'), lighter(css('--b-p')), css('--b-p')];
  };

  // Told of size changes instead of measuring every frame.
  let [w, tall] = [0, 0];
  const size = new ResizeObserver(([e]) => {
    const scale = Math.min(devicePixelRatio, 1.5);
    w = Math.round(e!.contentRect.width * scale);
    tall = Math.round(e!.contentRect.height * scale);
  });
  size.observe(canvas);
  signal.addEventListener('abort', () => size.disconnect());

  let drawing: { id: string; draw: Draw } | null = null;
  let settled = '';
  frames(() => Number(option('fps')), (seconds) => {
    if (!w || !tall) return;
    const sound = listen(seconds, option<number>('smooth') / 100);
    const id = hole ? 'ring' : option<string>('style');
    const look = { count: option<number>('count'), power: option<number>('power') / 100, colours: colours() };
    // While paused, only a change of settings needs drawing.
    const now = sound.still ? [id, w, tall, look.count, look.colours].join() : '';
    if (now && now === settled) return;
    settled = now;
    if (canvas.width !== w || canvas.height !== tall) [canvas.width, canvas.height] = [w, tall];
    else g.clearRect(0, 0, w, tall);
    if (drawing?.id !== id) drawing = { id, draw: hole ? ring(hole) : style(id) };
    drawing.draw(g, w, tall, sound, look, seconds);
  }, signal);
  return canvas;
}

/** Mixed with white, so it shows on dark glass. */
function lighter(hex: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return '#ffffff';
  return `#${[1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.6 + 255 * 0.4).toString(16).padStart(2, '0')).join('')}`;
}
