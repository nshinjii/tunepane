// What the Marketplace holds out of the box. Plugins here are ordinary add-ons and run in
// the same closed-off engine as anyone else's, so they double as examples.
import { BUILT_IN, normalise, type Backdrop, type Theme } from '../theme/theme';

export interface Item {
  type: 'theme' | 'plugin' | 'look';
  name: string;
  author: string;
  description: string;
  version: string;
  /** The file itself, or where to get it. */
  file?: string;
  url?: string;
}

const theme = (name: string, description: string, colours: [accent: string, bg: string, surface: string, text: string, muted: string], backdrop: Partial<Backdrop>, more: Partial<Theme> = {}): Item => {
  const [accent, bg, surface, text, muted] = colours;
  return { type: 'theme', name, author: 'Tunepane', description, version: '1.0',
    file: JSON.stringify({ tunepaneTheme: 1, theme: { ...normalise({}), ...more, name, accent, bg, surface, text, muted, backdrop: { ...BUILT_IN[0]!.backdrop, ...backdrop } } }) };
};
const plugin = (id: string, name: string, description: string, permissions: string[], options: object[], code: string): Item => ({
  type: 'plugin', name, author: 'Tunepane', description, version: '1.0',
  file: JSON.stringify({ tunepanePlugin: 1, id, name, author: 'Tunepane', description, version: '1.0', permissions, options, code }),
});
const look = (id: string, name: string, description: string, css: string): Item => ({
  type: 'look', name, author: 'Tunepane', description, version: '1.0',
  file: JSON.stringify({ tunepanePlugin: 1, id, name, author: 'Tunepane', description, version: '1.0', permissions: ['look'], css }),
});
const range = (key: string, label: string, min: number, max: number, def: number, unit: string, step = 1) => ({ key, label, type: 'range', min, max, step, default: def, unit });

export const COLLECTION: readonly Item[] = [
  theme('Sunset Drive', 'Warm orange fading into violet.', ['#fb7185', '#140812', '#2a1322', '#fff1f2', '#d3a8b6'], { kind: 'gradient', colors: ['#9a3412', '#831843', '#3b0764'], opacity: 80, speed: 25 }),
  theme('Sakura', 'Soft pink petals on dark plum.', ['#f9a8d4', '#12060f', '#27101f', '#fdf2f8', '#d0a7bf'], { kind: 'particles', colors: ['#f9a8d4', '#fbcfe8', '#f472b6'], opacity: 70, speed: 20 }),
  theme('Midnight Gold', 'Black with a gold accent and nothing moving.', ['#d4a72c', '#050505', '#151310', '#faf5e6', '#b0a78f'], { kind: 'none' }, { radius: 10, hover: 'glow' }),
  theme('Deep Space', 'Stars that jump with the bass.', ['#38bdf8', '#02030a', '#0c1224', '#f0f9ff', '#93a4c3'], { kind: 'stars', colors: ['#1e3a8a', '#0891b2', '#e0f2fe'], opacity: 95, speed: 45, react: 80 }),
  theme('Matcha', 'Calm greens with a slow glow.', ['#a3c76d', '#0b100a', '#192118', '#f6fbef', '#aab99e'], { kind: 'aurora', colors: ['#4d7c0f', '#166534', '#a3e635'], opacity: 35, speed: 12 }),
  theme('Ink', 'Dark blue liquid.', ['#6d8bff', '#04060f', '#10162b', '#eef2ff', '#9aa5cc'], { kind: 'fluid', colors: ['#1e1b4b', '#1d4ed8', '#0f766e'], opacity: 65, speed: 25, react: 30 }),
  theme('Terminal', 'Green on black, square corners, fixed-width letters.', ['#4ade80', '#000000', '#0c130d', '#dcfce7', '#86b395'], { kind: 'none' }, { font: 'Consolas', radius: 0, glass: 0, hover: 'none' }),
  theme('Candy', 'Bright, bouncy and round.', ['#f472b6', '#170a24', '#2c1640', '#fdf4ff', '#cbb0dc'], { kind: 'fluid', colors: ['#a21caf', '#db2777', '#7c3aed'], opacity: 75, speed: 45, react: 60 }, { radius: 32, hover: 'zoom' }),

  plugin('skip-list', 'Skip List', 'Skips songs by artists you don’t want to hear, or with certain words in the title.', ['control'],
    [{ key: 'words', label: 'Artists or words, with commas between', type: 'text', default: '' }], `
const words = tunepane.option('words').toLowerCase().split(',').map((w) => w.trim()).filter(Boolean);
tunepane.status(words.length ? 'Watching for ' + words.length + (words.length === 1 ? ' name.' : ' names.') : 'Add a name to start.');
tunepane.on('song', (s) => {
  const hit = words.find((w) => (s.title + ' ' + s.artist).toLowerCase().includes(w));
  if (hit) { tunepane.status('Skipped ' + s.title + '.'); tunepane.next(); }
});`),
  plugin('song-limit', 'Song Limit', 'Moves on after a few minutes, however long the song is. Good for parties.', ['control'],
    [range('minutes', 'Move on after', 1, 10, 3, ' min', 0.5)], `
const most = tunepane.option('minutes') * 60;
let done = '';
tunepane.on('second', (s) => {
  if (s.position < most || s.id === done) return;
  done = s.id;
  tunepane.next();
});`),
  plugin('intro-skip', 'Intro Skip', 'Starts every song a few seconds in.', ['control'],
    [range('seconds', 'Skip the first', 1, 60, 10, ' s')], `
const by = tunepane.option('seconds');
let done = '';
tunepane.on('second', (s) => {
  if (s.id === done) return;
  done = s.id;
  if (s.position < by && s.duration > by * 3) tunepane.seek(by);
});`),
  plugin('evening-volume', 'Evening Volume', 'Keeps the volume down late at night.', ['control'],
    [range('from', 'From', 18, 23, 22, ':00'), range('until', 'Until', 4, 10, 7, ':00'), range('most', 'Loudest', 5, 90, 35, '%', 5)], `
tunepane.on('second', (s) => {
  const hour = new Date().getHours();
  const night = hour >= tunepane.option('from') || hour < tunepane.option('until');
  tunepane.status(night ? 'Keeping it quiet.' : '');
  if (night && s.volume > tunepane.option('most')) tunepane.volume(tunepane.option('most'));
});`),
  plugin('ear-break', 'Ear Break', 'Reminds you to rest your ears after listening for a while.', ['notify'],
    [range('minutes', 'Remind me after', 15, 180, 60, ' min', 15)], `
let heard = 0;
let paused = 0;
tunepane.on('pause', () => { paused = Date.now(); });
tunepane.on('play', () => { if (paused && Date.now() - paused > 5 * 60000) heard = 0; });
tunepane.on('second', () => {
  if (++heard < tunepane.option('minutes') * 60) return;
  heard = 0;
  tunepane.notify('Time for a break', 'You’ve been listening for ' + tunepane.option('minutes') + ' minutes.');
});`),
  plugin('session-counter', 'Session Counter', 'Counts the songs and minutes since you opened Tunepane.', [], [], `
let songs = 0;
let seconds = 0;
const show = () => tunepane.status(songs + (songs === 1 ? ' song, ' : ' songs, ') + Math.floor(seconds / 60) + ' min.');
tunepane.on('song', () => { songs++; show(); });
tunepane.on('second', () => { if (++seconds % 60 === 0) show(); });`),

  look('square-covers', 'Square Covers', 'Sharp corners on all artwork.', 'ytmusic-two-row-item-renderer :is(img, .image-wrapper, ytmusic-item-thumbnail-overlay-renderer), ytmusic-responsive-list-item-renderer img, ytmusic-player { border-radius: 0 !important; }'),
  look('quiet-covers', 'Quiet Covers', 'Artwork is black and white until you point at it.', 'ytmusic-two-row-item-renderer img { filter: grayscale(1); transition: filter .3s; } ytmusic-two-row-item-renderer:hover img { filter: none; }'),
  look('no-explicit-badge', 'No Explicit Badges', 'Hides the small E next to songs.', 'ytmusic-inline-badge-renderer { display: none !important; }'),
  look('no-chips', 'No Mood Buttons', 'Hides the row of moods, such as Energise and Relax, on Home.', 'ytmusic-chip-cloud-renderer { display: none !important; }'),
];
