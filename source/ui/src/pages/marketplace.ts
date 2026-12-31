import { fill, h } from '../dom';
import { asPlugin, permissions } from '../market/addons';
import { COLLECTION, type Item } from '../market/collection';
import { plugins } from '../plugins/manager';
import { native, store, type Addon, type Installed } from '../store';
import { cssProblem } from '../theme/css';
import { modern, readTheme } from '../theme/share';
import { MAX_THEMES, type Theme } from '../theme/theme';
import type { Page } from './index';
import { sample } from './themes';

const words = (e: unknown) => (e instanceof Error ? e.message : String(e));
const slug = (name: string) => `shop-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`;
const TYPES = { all: 'All', theme: 'Themes', plugin: 'Plugins', look: 'Looks' } as const;

/** Is `a` newer than `b`? */
export function newer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x![i] ?? 0) !== (y![i] ?? 0)) return (x![i] ?? 0) > (y![i] ?? 0);
  return false;
}

export const marketplace: Page = (signal) => {
  let type: keyof typeof TYPES = 'all';
  let search = '';
  let installed: Installed[] = [];
  const updates = new Map<string, string>();
  const outside = new Map<string, { name: string; items: Item[] }>();
  const status = h('p', { className: 'status news', role: 'status' });
  const say = (text: string) => { status.textContent = text; };
  const grid = h('div', { className: 'grid market' });
  const waiting = h('div', {});
  const mine = h('div', {});
  const lists = h('div', {});

  const refresh = async () => {
    installed = await native.addonList();
    plugins.setInstalled(installed.map(asPlugin));
    if (!signal.aborted) draw();
  };
  const fail = (e: unknown) => say(words(e));

  async function addPlugin(text: string, source: string): Promise<void> {
    const a = await native.addonCheck(text);
    const problem = a.css ? cssProblem(a.css) : '';
    if (problem) throw new Error(`${a.name} wasn’t installed. ${problem}`);
    const known = installed.some((i) => i.addon.id === a.id);
    // An update starts again with its settings. A new one starts switched on.
    const old = plugins.all().find((p) => p.id === `addon-${a.id}`);
    const on = old ? plugins.state(old).enabled : true;
    if (old) plugins.stop(old);
    await native.addonInstall(text, source);
    updates.delete(a.id);
    await refresh();
    plugins.setEnabled(plugins.all().find((p) => p.id === `addon-${a.id}`)!, on);
    say(known ? `${a.name} updated to ${a.version}.` : `${a.name} installed and switched on. Its settings are in Plugins.`);
  }

  function addTheme(t: Theme): void {
    const themes = store.get().themes.filter((x) => x.id !== t.id);
    if (themes.length >= MAX_THEMES) return say(`You have ${MAX_THEMES} themes, which is the most Tunepane keeps. Delete one first.`);
    store.update({ themes: [...themes, t], theme: t.id });
    say(`${t.name} added to your themes and switched on.`);
    draw();
  }

  /** Shows what a file from outside is and wants, before anything is installed. */
  async function review(text: string, source: string): Promise<void> {
    const kind = JSON.parse(modern(text)) as { tunepaneTheme?: number; tunepanePlugin?: number; tunepaneCatalogue?: number };
    if (kind.tunepaneCatalogue) {
      if (!source) throw new Error('A catalogue has to be added by its address, so Tunepane can look for changes.');
      const all = [...new Set([...store.get().catalogues, source])];
      if (all.length > 10) throw new Error('Ten catalogues is the most Tunepane keeps.');
      read(source, text);
      store.update({ catalogues: all });
      say('Catalogue added.');
      return draw();
    }
    const done = () => fill(waiting);
    const ask = (title: string, about: string, lines: string[], note: string, go: () => Promise<void> | void) => {
      fill(waiting, h('div', { className: 'card review' }, h('strong', {}, title), h('p', {}, about),
        lines.length > 0 && h('ul', { 'aria-label': 'It can' }, ...lines.map((l) => h('li', {}, l))), note && h('p', { className: 'fine' }, note),
        h('div', { className: 'actions' },
          h('button', { className: 'primary', onclick: () => void Promise.resolve(go()).then(done, fail) }, 'Install'),
          h('button', { className: 'plain', onclick: done }, 'Cancel'))));
      waiting.scrollIntoView({ block: 'center' });
    };
    say('');
    const from = source ? `From ${new URL(source).host}. ` : '';
    if (kind.tunepanePlugin) {
      const a = await native.addonCheck(text);
      ask(`${a.name} ${a.version}`, `${from}By ${a.author || 'an unnamed author'}. ${a.description}`, permissions(a), 'It can’t reach your account, your files or the internet.', () => addPlugin(text, source));
    } else {
      const t = await readTheme(text);
      ask(t.name, `${from}A theme${t.css ? ' with its own CSS' : ''}.`, [], '', () => addTheme(t));
    }
  }

  /** Lists in other people's catalogues are only names and links until you choose one. */
  function read(url: string, text: string): void {
    const c = JSON.parse(modern(text)) as { tunepaneCatalogue?: number; name?: unknown; items?: unknown };
    if (c.tunepaneCatalogue !== 1 || !Array.isArray(c.items)) throw new Error('That catalogue is damaged, or needs a newer version of Tunepane.');
    const line = (v: unknown, most: number) => (typeof v === 'string' ? v.slice(0, most) : '');
    const items = (c.items as Record<string, unknown>[]).slice(0, 500).flatMap((i): Item[] => {
      let link: URL;
      try { link = new URL(String(i.url), url); } catch { return []; }
      if (link.protocol !== 'https:' || !line(i.name, 40) || !['theme', 'plugin', 'look'].includes(String(i.type))) return [];
      return [{ type: i.type as Item['type'], name: line(i.name, 40), author: line(i.author, 40), description: line(i.description, 200), version: line(i.version, 20), url: link.href }];
    });
    outside.set(url, { name: line(c.name, 60) || new URL(url).host, items });
  }

  function card(i: Item, from = ''): HTMLElement {
    const file = i.file ? (JSON.parse(i.file) as { theme?: Theme } & Addon) : null;
    const id = file?.id ?? '';
    const have = i.type === 'theme' ? store.get().themes.some((t) => t.id === slug(i.name)) : installed.find((x) => x.addon.id === id);
    const stale = file && typeof have === 'object' && newer(i.version, have.addon.version);
    const get = async () => {
      if (!i.file) return review(await native.fetch(i.url!), i.url!);
      if (i.type === 'theme') return addTheme({ ...(await readTheme(i.file)), id: slug(i.name) });
      return addPlugin(i.file, '');
    };
    const button = h('button', { className: have && !stale ? 'plain' : 'primary', disabled: !!have && !stale }, stale ? 'Update' : have ? 'Added' : i.file ? 'Add' : 'Look');
    button.setAttribute('aria-label', `${button.textContent} ${i.name}`);
    button.addEventListener('click', () => { button.disabled = true; get().catch(fail).finally(() => { if (button.isConnected && !have) button.disabled = false; }); });
    return h('article', { className: 'card' },
      file?.theme ? sample(file.theme) : null,
      h('header', {}, h('div', {}, h('strong', {}, i.name), h('p', {}, i.description)), button),
      h('p', { className: 'fine' }, `${TYPES[i.type].slice(0, -1)} by ${i.author || 'an unnamed author'}${from && `, from ${from}`}`),
      file && !file.theme && h('details', {}, h('summary', {}, 'What it can do'), h('ul', {}, ...permissions(file).map((p) => h('li', {}, p)))));
  }

  function drawGrid(): void {
    const fits = (i: Item) => (type === 'all' || i.type === type) && `${i.name} ${i.author} ${i.description}`.toLowerCase().includes(search);
    const cards = [...COLLECTION.filter(fits).map((i) => card(i)), ...[...outside.values()].flatMap((c) => c.items.filter(fits).map((i) => card(i, c.name)))];
    fill(grid, ...(cards.length ? cards : [h('p', {}, 'Nothing matches. Try another word.')]));
  }

  function draw(): void {
    drawGrid();
    fill(mine, installed.length > 0 && h('h2', {}, 'Installed plugins and looks'), ...installed.map(({ addon: a, source }) => {
      const remove = h('button', { className: 'plain' }, 'Remove');
      remove.setAttribute('aria-label', `Remove ${a.name}`);
      remove.addEventListener('click', () => {
        const p = plugins.all().find((x) => x.id === `addon-${a.id}`);
        if (p) plugins.forget(p);
        native.addonRemove(a.id).then(refresh).then(() => say(`${a.name} removed.`), fail);
      });
      const update = updates.get(a.id);
      return h('div', { className: 'card row' }, h('div', {}, h('strong', {}, `${a.name} ${a.version}`), h('p', {}, source ? `From ${new URL(source).host}` : a.author === 'Tunepane' ? 'Updates with Tunepane' : 'From a file')),
        h('div', { className: 'actions' }, update !== undefined && h('button', { className: 'primary', onclick: () => void review(update, source).catch(fail) }, 'Update'), remove));
    }), installed.some((i) => i.source) && h('button', { className: 'plain', onclick: () => void checkUpdates() }, 'Check for updates'));
    fill(lists, ...store.get().catalogues.map((url) => h('div', { className: 'card row' },
      h('div', {}, h('strong', {}, outside.get(url)?.name ?? new URL(url).host), h('p', { className: 'path' }, url)),
      h('button', { className: 'plain', onclick: () => { outside.delete(url); store.update({ catalogues: store.get().catalogues.filter((c) => c !== url) }); draw(); } }, 'Remove'))));
  }

  async function checkUpdates(): Promise<void> {
    say('Checking…');
    const lost: string[] = [];
    await Promise.all(installed.filter((i) => i.source).map(async ({ addon: a, source }) => {
      try {
        const text = await native.fetch(source);
        const found = await native.addonCheck(text);
        if (found.id === a.id && newer(found.version, a.version)) updates.set(a.id, text);
      } catch { lost.push(a.name); }
    }));
    say(`${updates.size === 0 ? 'No updates.' : updates.size === 1 ? 'One update.' : `${updates.size} updates.`}${lost.length ? ` Couldn’t check ${lost.join(', ')}.` : ''}`);
    draw();
  }

  const filters = Object.entries(TYPES).map(([id, label]) => {
    const b = h('button', { className: 'plain', 'aria-pressed': String(id === type) }, label);
    b.addEventListener('click', () => { type = id as keyof typeof TYPES; filters.forEach((x) => x.setAttribute('aria-pressed', String(x === b))); drawGrid(); });
    return b;
  });
  const find = h('input', { type: 'text', placeholder: 'Search the Marketplace', 'aria-label': 'Search the Marketplace', spellcheck: false });
  find.addEventListener('input', () => { search = find.value.trim().toLowerCase(); drawGrid(); });
  const link = h('input', { type: 'text', placeholder: 'https://', 'aria-label': 'Link', spellcheck: false });
  const open = h('button', { className: 'plain' }, 'Open link');
  open.addEventListener('click', () => {
    open.disabled = true;
    say('Opening…');
    const url = link.value.trim();
    native.fetch(url).then((text) => review(text, url)).then(() => { link.value = ''; }).catch(fail).finally(() => { open.disabled = false; });
  });
  const pick = h('input', { type: 'file', accept: '.tunepane-theme,.tunepane-plugin,.byco-theme,.byco-plugin,.json' });
  pick.addEventListener('change', () => {
    const f = pick.files?.[0];
    pick.value = '';
    if (!f) return;
    if (f.size > 16 * 1024 * 1024) return say('That file is too big.');
    f.text().then((text) => review(text, '')).catch((e: unknown) => say(e instanceof SyntaxError ? 'That isn’t a Tunepane theme or plugin file.' : words(e)));
  });

  refresh().catch(fail);
  drawGrid();
  for (const url of store.get().catalogues) native.fetch(url).then((t) => { read(url, t); if (!signal.aborted) draw(); }).catch(() => say(`Couldn’t open the catalogue at ${new URL(url).host}.`));
  return h('div', {},
    h('h1', {}, 'Marketplace'),
    h('p', { className: 'lead' }, 'Themes, plugins and small looks to add to Tunepane. Plugins from here run on their own, away from your account, your files and the internet.'),
    h('div', { className: 'filters' }, find, ...filters),
    status, waiting, grid, mine,
    h('h2', {}, 'Add from somewhere else'),
    h('div', { className: 'card' }, h('strong', {}, 'A link or file'),
      h('p', {}, 'For a theme or plugin someone shared, or the address of a whole catalogue. You see what it is before it’s installed.'),
      h('div', { className: 'filters' }, link, open, h('button', { className: 'plain', onclick: () => pick.click() }, 'Choose a file'))),
    lists);
};
