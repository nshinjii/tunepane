export type Hover = 'none' | 'lift' | 'zoom' | 'glow';
export type BackdropKind = 'none' | 'gradient' | 'aurora' | 'album' | 'image' | 'stars' | 'particles' | 'fluid' | 'video';

export interface Backdrop {
  kind: BackdropKind;
  colors: [string, string, string];
  /** Id of a saved wallpaper. */
  image: string | null;
  /** Id of a saved video or GIF. */
  video: string | null;
  opacity: number;
  blur: number;
  zoom: number;
  speed: number;
  /** How strongly it moves with the bass, 0 to 100. */
  react: number;
}

/** Limits match core/src/theme.rs, which checks them again before saving. */
export interface Theme {
  id: string;
  name: string;
  accent: string;
  bg: string;
  surface: string;
  text: string;
  muted: string;
  font: string;
  radius: number;
  glass: number;
  hover: Hover;
  backdrop: Backdrop;
  css: string;
}

export const DEFAULT_THEME = 'byco';
export const MAX_CSS = 20_000;
export const MAX_THEMES = 60;

/** Near-black with one forest green. Any other colour comes from the artwork of what's playing. */
const BASE: Theme = {
  id: DEFAULT_THEME, name: 'Tunepane', accent: '#2e7d4f', bg: '#060807', surface: '#151716', text: '#f4f6f5', muted: '#a0a6a3',
  font: '', radius: 16, glass: 20, hover: 'lift', css: '',
  backdrop: { kind: 'album', colors: ['#16301f', '#0d1a13', '#1b3a28'], image: null, video: null, opacity: 100, blur: 70, zoom: 160, speed: 30, react: 0 },
};

type Look = Partial<Omit<Theme, 'backdrop'>> & { backdrop?: Partial<Backdrop> };
const make = (id: string, name: string, look: Look): Theme =>
  ({ ...BASE, ...look, id, name, backdrop: { ...BASE.backdrop, ...look.backdrop } });

export const BUILT_IN: readonly Theme[] = [
  BASE,
  make('northern-lights', 'Northern Lights', {
    accent: '#10b981', bg: '#03110f', surface: '#0d211e', text: '#ecfdf5', muted: '#9dbdb4',
    backdrop: { kind: 'aurora', colors: ['#059669', '#0ea5e9', '#7c3aed'], opacity: 55 },
  }),
  make('black', 'Black', { backdrop: { kind: 'none' } }),
  make('ember', 'Ember', {
    accent: '#ea580c', bg: '#120805', surface: '#24140e', text: '#fff7ed', muted: '#c9aa98', hover: 'glow',
    backdrop: { kind: 'aurora', colors: ['#c2410c', '#b91c1c', '#d97706'], opacity: 45, speed: 20 },
  }),
  make('deep-sea', 'Deep Sea', {
    accent: '#0ea5e9', bg: '#020b18', surface: '#0c1c30', text: '#f0f9ff', muted: '#94aec7',
    backdrop: { kind: 'gradient', colors: ['#0c4a6e', '#020b18', '#134e4a'], opacity: 80, speed: 20 },
  }),
  make('neon', 'Neon', {
    accent: '#e11d9b', bg: '#0b0314', surface: '#1c0d2b', text: '#fdf4ff', muted: '#bda3cf', radius: 6, hover: 'glow',
    backdrop: { kind: 'gradient', colors: ['#4c1d95', '#0b0314', '#9d174d'], opacity: 80, speed: 50 },
  }),
  make('forest', 'Forest', {
    accent: '#65a30d', bg: '#0a0f08', surface: '#171f13', text: '#f7fee7', muted: '#a9b89a', radius: 14, backdrop: { kind: 'none' },
  }),
  make('galaxy', 'Galaxy', {
    accent: '#8b5cf6', bg: '#04040d', surface: '#12122a', text: '#f5f3ff', muted: '#a9a6cc',
    backdrop: { kind: 'stars', colors: ['#4c1d95', '#0e7490', '#f0abfc'], opacity: 90, react: 50 },
  }),
  make('lava', 'Lava', {
    accent: '#f43f5e', bg: '#0d0308', surface: '#240c16', text: '#fff1f2', muted: '#cfa3ae',
    backdrop: { kind: 'fluid', colors: ['#7f1d1d', '#be123c', '#c2410c'], opacity: 60, react: 40 },
  }),
  make('fireflies', 'Fireflies', {
    accent: '#d9a406', bg: '#060a06', surface: '#141c13', text: '#fefce8', muted: '#b3b79a',
    backdrop: { kind: 'particles', colors: ['#facc15', '#84cc16', '#f59e0b'], opacity: 75, react: 40 },
  }),
  make('mono', 'Mono', {
    accent: '#e5e5e5', bg: '#0a0a0a', surface: '#181818', text: '#fafafa', muted: '#a3a3a3', radius: 4, glass: 0, hover: 'none', backdrop: { kind: 'none' },
  }),
];

export function findTheme(id: string, mine: readonly Theme[]): Theme {
  return mine.find((t) => t.id === id) ?? BUILT_IN.find((t) => t.id === id) ?? BASE;
}

export const newId = (): string => `my-${crypto.randomUUID()}`;

/** Turns anything, such as an imported file, into a safe theme. */
export function normalise(input: unknown): Theme {
  const raw = (typeof input === 'object' && input ? input : {}) as Record<string, unknown>;
  const back = (typeof raw.backdrop === 'object' && raw.backdrop ? raw.backdrop : {}) as Record<string, unknown>;
  const text = (v: unknown, ok: RegExp, d: string) => (typeof v === 'string' && ok.test(v) ? v : d);
  const hex = (v: unknown, d: string) => text(v, /^#[0-9a-f]{6}$/i, d);
  const num = (v: unknown, min: number, max: number, d: number) =>
    (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v))) : d);
  const b = BASE.backdrop;
  const colors = Array.isArray(back.colors) ? back.colors : [];
  return {
    id: newId(),
    name: (typeof raw.name === 'string' ? raw.name.replace(/\p{Cc}/gu, '').trim().slice(0, 40) : '') || 'Imported theme',
    accent: hex(raw.accent, BASE.accent), bg: hex(raw.bg, BASE.bg), surface: hex(raw.surface, BASE.surface),
    text: hex(raw.text, BASE.text), muted: hex(raw.muted, BASE.muted),
    font: text(raw.font, FONT_NAME, ''),
    radius: num(raw.radius, 0, 32, BASE.radius), glass: num(raw.glass, 0, 40, BASE.glass),
    hover: text(raw.hover, /^(none|lift|zoom|glow)$/, BASE.hover) as Hover,
    css: typeof raw.css === 'string' && raw.css.length <= MAX_CSS ? raw.css : '',
    backdrop: {
      kind: text(back.kind, /^(none|gradient|aurora|album|image|stars|particles|fluid|video)$/, 'none') as BackdropKind,
      colors: [hex(colors[0], b.colors[0]), hex(colors[1], b.colors[1]), hex(colors[2], b.colors[2])],
      image: null, video: null,
      opacity: num(back.opacity, 0, 100, b.opacity), blur: num(back.blur, 0, 80, b.blur),
      zoom: num(back.zoom, 100, 200, b.zoom), speed: num(back.speed, 0, 100, b.speed), react: num(back.react, 0, 100, 0),
    },
  };
}

export const FONT_NAME = /^[\p{L}\p{N} _-]{0,60}$/u;
