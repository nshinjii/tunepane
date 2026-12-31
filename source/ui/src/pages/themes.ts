import { h, row } from '../dom';
import { store } from '../store';
import { cssProblem } from '../theme/css';
import { isScene } from '../theme/scene';
import { exportTheme, importTheme } from '../theme/share';
import {
  BUILT_IN, DEFAULT_THEME, FONT_NAME, MAX_THEMES, findTheme, newId, type Backdrop, type BackdropKind, type Hover, type Theme,
} from '../theme/theme';
import { addWallpaper } from '../theme/wallpaper';
import { addVideo } from '../theme/video';
import type { Page } from './index';

const FONTS = ['Segoe UI', 'Arial', 'Bahnschrift', 'Calibri', 'Cambria', 'Comic Sans MS', 'Consolas', 'Georgia', 'Trebuchet MS', 'Verdana'];
const HOVERS: Record<Hover, string> = { none: 'None', lift: 'Lift', zoom: 'Zoom', glow: 'Glow' };
const KINDS: Record<BackdropKind, string> = {
  none: 'Plain colour', gradient: 'Moving gradient', aurora: 'Aurora', album: 'Album art of the song playing', image: 'My own picture',
  video: 'My own video or GIF', stars: 'Galaxy', particles: 'Particles', fluid: 'Fluid',
};

/** A tiny picture of a theme. */
export function sample(t: Theme): HTMLElement {
  const box = h('div', { className: 'sample' }, h('i'), h('i'));
  const [side, bar] = box.children as unknown as [HTMLElement, HTMLElement];
  // Stars and particles are mostly empty space, so show them mostly dark.
  const strength = t.backdrop.opacity * ({ stars: 0.35, particles: 0.25 } as Record<string, number>)[t.backdrop.kind]! || t.backdrop.opacity;
  const [a, b, c] = t.backdrop.colors.map((x) => `color-mix(in srgb, ${x} ${strength}%, ${t.bg})`);
  box.style.background = t.backdrop.kind !== 'none' && t.backdrop.kind !== 'image'
    ? `linear-gradient(135deg, ${a}, ${b}, ${c})` : t.bg;
  side.style.background = t.surface;
  bar.style.background = t.accent;
  return box;
}

export const themes: Page = (signal) => {
  const page = h('div', {});
  const status = h('p', { className: 'status', role: 'status' });
  const say = (text: string) => { status.textContent = text; };
  const fail = (e: unknown) => say(e instanceof Error ? e.message : String(e));
  const current = () => findTheme(store.get().theme, store.get().themes);
  signal.addEventListener('abort', () => store.flush());

  const use = (id: string) => { store.update({ theme: id }); say(''); draw(); };
  const add = (theme: Theme) => {
    const mine = store.get().themes;
    if (mine.length >= MAX_THEMES) return say(`You have ${MAX_THEMES} themes, which is the most Tunepane keeps. Delete one first.`);
    store.update({ themes: [...mine, theme], theme: theme.id });
    draw();
  };
  const copy = (name: string) => add({ ...structuredClone(current()), id: newId(), name: name.slice(0, 40) });
  const edit = (change: Partial<Theme>) => {
    const { theme: id, themes: all } = store.get();
    store.preview({ themes: all.map((t) => (t.id === id ? { ...t, ...change } : t)) });
  };
  const editBackdrop = (change: Partial<Backdrop>) => edit({ backdrop: { ...current().backdrop, ...change } });

  const pickFile = (accept: string, f: (file: File) => Promise<void>) => {
    const input = h('input', { type: 'file', accept });
    input.addEventListener('change', () => { if (input.files?.[0]) f(input.files[0]).catch(fail); });
    input.click();
  };

  function card(t: Theme): HTMLElement {
    return h('button', {
      className: 'theme', 'aria-pressed': String(t.id === store.get().theme), onclick: () => use(t.id),
    }, sample(t), h('span', {}, t.name));
  }

  function editor(t: Theme): HTMLElement {
    const colour = (label: string, value: string, set: (v: string) => void) => {
      const input = h('input', { type: 'color', value, 'aria-label': label });
      input.addEventListener('input', () => set(input.value));
      return input;
    };
    const line = (label: string, control: Node) => h('div', { className: 'option' }, h('span', {}, label), control);
    const slider = (label: string, value: number, max: number, unit: string, set: (n: number) => void, min = 0) => {
      const out = h('output', {}, `${value}${unit}`);
      const input = h('input', { type: 'range', min, max, step: 1, 'aria-label': label });
      input.value = String(value);
      input.addEventListener('input', () => { out.textContent = `${input.value}${unit}`; set(input.valueAsNumber); });
      return h('label', { className: 'option' }, h('span', {}, label), input, out);
    };
    const choice = <T extends string>(label: string, value: T, all: Record<T, string>, set: (v: T) => void) => {
      const select = h('select', { 'aria-label': label },
        ...(Object.keys(all) as T[]).map((k) => h('option', { value: k, selected: k === value }, all[k])));
      select.addEventListener('change', () => set(select.value as T));
      return line(label, select);
    };

    const name = h('input', { type: 'text', value: t.name, maxLength: 40, 'aria-label': 'Theme name' });
    name.addEventListener('change', () => { edit({ name: name.value.trim() || 'My theme' }); draw(); });

    const fontNames = h('datalist', { id: 'fonts' }, ...FONTS.map((f) => h('option', { value: f })));
    const font = h('input', { type: 'text', value: t.font, placeholder: 'Default', 'aria-label': 'Font' });
    font.setAttribute('list', 'fonts');
    font.addEventListener('input', () => { if (FONT_NAME.test(font.value)) edit({ font: font.value.trim() }); });

    const b = t.backdrop;
    const scene = isScene(b.kind);
    const picture = b.kind === 'image' || b.kind === 'album' || b.kind === 'video';
    const drawn = b.kind === 'gradient' || b.kind === 'aurora' || scene;
    const choose = h('button', { className: 'plain' }, b.image ? 'Change picture' : 'Choose picture');
    choose.addEventListener('click', () => pickFile('image/*', async (file) => {
      say('Adding your picture…');
      const image = await addWallpaper(file);
      if (store.get().theme !== t.id) return;
      editBackdrop({ image });
      say('');
      draw();
    }));

    const film = h('button', { className: 'plain' }, b.video ? 'Change file' : 'Choose file');
    film.addEventListener('click', () => pickFile('video/mp4,video/webm,image/gif', async (file) => {
      say('Adding your video…');
      const video = await addVideo(file);
      if (store.get().theme !== t.id) return;
      editBackdrop({ video });
      say('');
      draw();
    }));

    const cssStatus = h('p', { className: 'status', role: 'status' });
    const css = h('textarea', { value: t.css, spellcheck: false, 'aria-label': 'Custom CSS', placeholder: 'ytmusic-nav-bar { border: 0 !important; }' });
    let typing = 0;
    css.addEventListener('input', () => {
      clearTimeout(typing);
      typing = window.setTimeout(() => {
        cssStatus.textContent = cssProblem(css.value);
        if (!cssStatus.textContent && store.get().theme === t.id) edit({ css: css.value });
      }, 300);
    });

    return h('div', { className: 'editor' },
      h('h2', {}, 'Editor'),
      h('p', { className: 'lead' }, 'Everything changes as you go and saves by itself.'),
      h('div', { className: 'card' },
        line('Name', name),
        line('Accent', colour('Accent', t.accent, (accent) => edit({ accent }))),
        line('Background', colour('Background', t.bg, (bg) => edit({ bg }))),
        line('Cards', colour('Cards', t.surface, (surface) => edit({ surface }))),
        line('Text', colour('Text', t.text, (text) => edit({ text }))),
        line('Quieter text', colour('Quieter text', t.muted, (muted) => edit({ muted })))),
      h('div', { className: 'card' },
        choice('Backdrop', b.kind, KINDS, (kind) => { editBackdrop({ kind }); draw(); }),
        b.kind === 'image' && line('Picture', choose),
        b.kind === 'video' && line('MP4, WebM or GIF, up to 40 MB', film),
        drawn && line('Colours', h('div', { className: 'trio' }, ...b.colors.map((c, i) =>
          colour(`Backdrop colour ${i + 1}`, c, (v) => {
            const colors = [...current().backdrop.colors] as Backdrop['colors'];
            colors[i] = v;
            editBackdrop({ colors });
          })))),
        b.kind !== 'none' && slider('Strength', b.opacity, 100, '%', (opacity) => editBackdrop({ opacity })),
        picture && slider('Blur', b.blur, 80, ' px', (blur) => editBackdrop({ blur })),
        picture && slider('Zoom', b.zoom, 200, '%', (zoom) => editBackdrop({ zoom }), 100),
        drawn && slider('Speed', b.speed, 100, '%', (speed) => editBackdrop({ speed })),
        scene && slider('Move with the bass', b.react, 100, '%', (react) => editBackdrop({ react })),
        (drawn || b.kind === 'video') && h('p', {}, store.get().lowRam ? (drawn ? 'Low RAM Mode is on, so the backdrop stays still.' : 'Low RAM Mode is on, so the video is hidden.') : 'Stops while you use another app, to save power.')),
      h('div', { className: 'card' },
        line('Font', h('div', {}, font, fontNames)),
        slider('Round corners', t.radius, 32, ' px', (radius) => edit({ radius })),
        slider('Glass blur', t.glass, 40, ' px', (glass) => edit({ glass })),
        choice('Hover effect on albums', t.hover, HOVERS, (hover) => edit({ hover }))),
      h('div', { className: 'card' },
        h('strong', {}, 'Custom CSS'),
        h('p', {}, 'For full control. If something breaks, right-click Tunepane’s tray icon and pick “Use the default theme”.'),
        css, cssStatus));
  }

  function draw(): void {
    if (signal.aborted) return;
    const t = current();
    const mine = store.get().themes;
    const own = mine.includes(t);
    const remove = h('button', { className: 'plain' }, 'Delete');
    remove.addEventListener('click', () => {
      if (remove.dataset.sure !== '1') {
        remove.dataset.sure = '1';
        remove.textContent = `Click again to delete ${t.name}`;
        return;
      }
      store.update({ themes: store.get().themes.filter((x) => x.id !== t.id), theme: DEFAULT_THEME });
      say(`${t.name} deleted.`);
      draw();
    });
    const button = (label: string, onclick: () => void, className = 'plain') => h('button', { className, onclick }, label);
    page.replaceChildren(
      h('h1', {}, 'Themes'),
      h('div', { className: 'themes' }, ...BUILT_IN.map(card)),
      h('h2', {}, 'My themes'),
      mine.length ? h('div', { className: 'themes' }, ...mine.map(card)) : h('p', {}, 'None yet. Pick a theme above and customise it, or import one.'),
      h('div', { className: 'actions' },
        own ? button('Duplicate', () => copy(`${t.name} copy`)) : button(`Customise ${t.name}`, () => copy(`My ${t.name}`), 'primary'),
        button('Import theme', () => pickFile('.tunepane-theme,.byco-theme,.json', async (file) => {
          const theme = await importTheme(file);
          say('');
          add(theme);
        })),
        button('Export theme', () => void exportTheme(current()).then((path) => say(`Saved to ${path}${current().backdrop.kind === 'video' ? '. The video itself isn’t included, so whoever imports it picks their own.' : ''}`), fail)),
        own && remove),
      status,
      own ? editor(t) : h('div', { className: 'card spaced' }, row('Want to change something?', `Choose “Customise ${t.name}” to make your own copy.`)));
  }

  draw();
  return page;
};
