import type { Plugin } from '../plugins/types';

/** Saved like a plugin's options, but lyrics have their own page instead of a switch. */
export const LYRICS: Plugin = {
  id: 'lyrics',
  name: 'Lyrics',
  category: 'Convenience',
  description: '',
  compatibility: '',
  resources: 'Low',
  permissions: [],
  options: [
    { key: 'karaoke', label: 'Karaoke: fill in each word as it’s sung', type: 'toggle', default: true },
    { key: 'size', label: 'Text size', type: 'range', min: 16, max: 64, step: 2, default: 32, unit: ' px' },
    { key: 'align', label: 'Position', type: 'select', default: 'left', choices: [{ value: 'left', label: 'Left' }, { value: 'center', label: 'Centre' }] },
    { key: 'colour', label: 'Colour of the line being sung', type: 'select', default: 'text', choices: [{ value: 'text', label: 'Text colour' }, { value: 'accent', label: 'Accent colour' }] },
    { key: 'glow', label: 'Glow', type: 'toggle', default: false },
    { key: 'offset', label: 'Timing (raise it if lyrics come too early)', type: 'range', min: -5, max: 5, step: 0.1, default: 0, unit: ' s' },
    { key: 'lrclib', label: 'Look up synced lyrics on lrclib.net', type: 'toggle', default: true },
  ],
  start() {},
};
