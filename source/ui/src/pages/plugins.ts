import { fill, h, toggle } from '../dom';
import { plugins as manager } from '../plugins/manager';
import { parseBands } from '../plugins/sound';
import type { Option, Plugin } from '../plugins/types';
import { store } from '../store';
import type { Page } from './index';

export const plugins: Page = (signal) => {
  const statuses = new Map<Plugin, HTMLElement>();
  const refresh = () => statuses.forEach((e, p) => { e.textContent = manager.status(p); });
  signal.addEventListener('abort', () => store.flush());
  const card = (p: Plugin) => {
    const status = h('p', { className: 'status', role: 'status' });
    statuses.set(p, status);
    // Only while it's on, so a plugin that's off runs nothing here either.
    const panel = h('div', {});
    const draw = (on: boolean) => fill(panel, on && p.panel ? p.panel() : null);
    draw(manager.state(p).enabled);
    return h('article', { className: 'card' },
      h('header', {},
        h('div', {}, h('strong', {}, p.name), h('p', {}, p.description)),
        toggle(p.name, manager.state(p).enabled, (on) => { manager.setEnabled(p, on); draw(on); })),
      status,
      controls(p),
      panel,
      h('details', {}, h('summary', {}, 'Details'),
        h('dl', {},
          ...pair('Works with', p.compatibility),
          ...pair('Extra memory and CPU', p.resources),
          ...pair('Can', p.permissions.join(', ')),
          ...pair('Updates', p.version ? `Version ${p.version}. Look for updates in the Marketplace` : 'Built in, updates with Tunepane'))));
  };
  const groups = (['Layout', 'Playback', 'Sound', 'Library', 'Integrations', 'Convenience', 'From the Marketplace'] as const).flatMap((category) => {
    const all = manager.all().filter((p) => p.category === category);
    return all.length ? [h('h2', {}, category), h('div', { className: 'grid' }, ...all.map(card))] : [];
  });
  manager.onStatus(refresh);
  signal.addEventListener('abort', () => manager.onStatus(() => {}));
  refresh();
  return h('div', {},
    h('h1', {}, 'Plugins'),
    h('p', { className: 'lead' }, 'A plugin that’s switched off runs no code. There are more in the Marketplace.'),
    ...groups);
};

const pair = (term: string, text: string) => [h('dt', {}, term), h('dd', {}, text)];

export function controls(p: Plugin): HTMLElement {
  const box = h('div', {});
  const watched = new Set(p.options.flatMap((o) => (o.when ? [o.when.key] : [])));
  const draw = () => box.replaceChildren(...p.options
    .filter((o) => !o.when || manager.value(p, o.when.key) === o.when.is)
    .map((o) => control(p, o, watched.has(o.key) ? draw : undefined)));
  draw();
  return box;
}

/** `redraw` is given when other options depend on this one. */
function control(p: Plugin, o: Option, redraw?: () => void): HTMLElement {
  const value = manager.value(p, o.key);
  if (o.type === 'toggle') {
    return h('div', { className: 'option' }, h('span', {}, o.label),
      toggle(o.label, value as boolean, (on) => manager.setOption(p, o.key, on)));
  }
  if (o.type === 'select') {
    const select = h('select', { 'aria-label': o.label },
      ...o.choices.map((c) => h('option', { value: c.value, selected: c.value === value }, c.label)));
    select.addEventListener('change', () => { manager.setOption(p, o.key, select.value); redraw?.(); });
    return h('div', { className: 'option' }, h('span', {}, o.label), select);
  }
  if (o.type === 'bands') return bands(p, o);
  if (o.type === 'text') {
    const input = h('input', { type: 'text', value: String(value), placeholder: o.placeholder ?? '', spellcheck: false, 'aria-label': o.label });
    input.addEventListener('change', () => manager.setOption(p, o.key, input.value.slice(0, 200)));
    return h('label', { className: 'option' }, h('span', {}, o.label), input);
  }
  const show = (n: number) => `${Number(n.toFixed(2))}${o.unit ?? ''}`;
  const out = h('output', {}, show(value as number));
  const range = h('input', { type: 'range', min: o.min, max: o.max, step: o.step, 'aria-label': o.label });
  range.value = String(value);
  const set = () => manager.setOption(p, o.key, range.valueAsNumber);
  range.addEventListener('input', () => { out.textContent = show(range.valueAsNumber); if (p.update) set(); });
  range.addEventListener('change', set);
  return h('label', { className: 'option' }, h('span', {}, o.label), range, out);
}

function bands(p: Plugin, o: Extract<Option, { type: 'bands' }>): HTMLElement {
  const name = (f: number) => (f >= 1000 ? `${f / 1000}k` : String(f));
  const levels = parseBands(String(manager.value(p, o.key)), o.bands.length);
  const save = () => manager.setOption(p, o.key, levels.join(','));
  const sliders = o.bands.map((f, i) => {
    const input = h('input', { type: 'range', min: -12, max: 12, step: 1, 'aria-label': `${name(f)} hertz` });
    input.value = String(levels[i]);
    const label = () => { input.title = `${name(f)} Hz: ${levels[i]! > 0 ? '+' : ''}${levels[i]} dB`; };
    label();
    input.addEventListener('input', () => { levels[i] = input.valueAsNumber; label(); save(); });
    return { input, label };
  });
  const presets = h('select', { 'aria-label': 'Preset' }, h('option', { value: '' }, 'Choose…'),
    ...o.presets.map((x, i) => h('option', { value: String(i) }, x.label)));
  presets.addEventListener('change', () => {
    const chosen = o.presets[Number(presets.value)];
    if (!presets.value || !chosen) return;
    sliders.forEach(({ input, label }, i) => {
      // Spread the ten preset levels over however many bands there are.
      const at = (i / (sliders.length - 1)) * (chosen.gains.length - 1);
      const [a, b] = [chosen.gains[Math.floor(at)]!, chosen.gains[Math.ceil(at)]!];
      levels[i] = Math.round(a + (b - a) * (at % 1));
      input.value = String(levels[i]);
      label();
    });
    save();
  });
  return h('div', {},
    h('div', { className: 'option' }, h('span', {}, 'Preset'), presets),
    h('div', { className: o.bands.length > 10 ? 'bands many' : 'bands' },
      ...sliders.map(({ input }, i) => h('div', {}, input, h('small', {}, name(o.bands[i]!))))));
}
