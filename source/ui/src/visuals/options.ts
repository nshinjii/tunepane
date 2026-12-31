import type { Plugin } from '../plugins/types';

const choices = (all: Record<string, string>) => Object.entries(all).map(([value, label]) => ({ value, label }));

/** Saved like a plugin's options, but visualizers have their own page. */
export const VISUALS: Plugin = {
  id: 'visualizers',
  name: 'Visualizers',
  category: 'Convenience',
  description: '',
  compatibility: '',
  resources: 'Medium',
  permissions: [],
  options: [
    { key: 'style', label: 'Style', type: 'select', default: 'bars', choices: choices({ bars: 'Bars', mirror: 'Mirrored bars', wave: 'Waveform', hills: 'Hills', dots: 'Dots', sparks: 'Sparks' }) },
    { key: 'colour', label: 'Colours', type: 'select', default: 'album', choices: choices({ album: 'From the album art', accent: 'Accent colour', rainbow: 'Rainbow', text: 'White' }) },
    { key: 'count', label: 'Bars', type: 'range', min: 16, max: 64, step: 4, default: 48 },
    { key: 'power', label: 'Height', type: 'range', min: 40, max: 160, step: 5, default: 100, unit: '%' },
    { key: 'smooth', label: 'Smoothness', type: 'range', min: 0, max: 100, step: 5, default: 60, unit: '%' },
    { key: 'fps', label: 'Frames per second (fewer uses less power)', type: 'select', default: '30', choices: choices({ 30: '30', 60: '60' }) },
    { key: 'strip', label: 'Show above the player bar', type: 'toggle', default: false },
    { key: 'layout', label: 'Now Playing layout', type: 'select', default: 'cover', choices: choices({ cover: 'Cover', ring: 'Ring', lyrics: 'Lyrics' }) },
  ],
  start() {},
  update() {},
};
