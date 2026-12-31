import { store, type OptionValue, type PluginState } from '../store';
import { adFree } from './ad-free';
import { autoReplay } from './auto-replay';
import { INTEGRATIONS } from './integrations';
import { LAYOUT } from './layout';
import { LIBRARY } from './library-tools';
import { playbackSpeed } from './playback-speed';
import { SOUND } from './sound';
import { sleepTimer } from './sleep-timer';
import { startupPage } from './startup-page';
import type { Plugin, PluginContext } from './types';

/** To add a plugin: write its file, then list it here. */
const BUILT_IN: readonly Plugin[] = [...LAYOUT, playbackSpeed, sleepTimer, autoReplay, adFree, ...SOUND, ...LIBRARY, ...INTEGRATIONS, startupPage];

interface Running { ctx: PluginContext; abort: AbortController; cleanup: (() => void) | void }

let installed: readonly Plugin[] = [];

const running = new Map<string, Running>();
const messages = new Map<string, string>();
let changed: () => void = () => {};

export const plugins = {
  all: (): readonly Plugin[] => [...BUILT_IN, ...installed],

  /** The ones from the Marketplace. Those already running keep running. */
  setInstalled(list: readonly Plugin[]): void { installed = list; },

  /** Stops one and drops its settings, once it's removed. */
  forget(p: Plugin): void {
    stop(p);
    const { [p.id]: _, ...rest } = store.get().plugins;
    store.update({ plugins: rest });
  },

  stop(p: Plugin): void { stop(p); },

  state(p: Plugin): PluginState {
    return store.get().plugins[p.id] ?? { enabled: false, options: {} };
  },

  value(p: Plugin, key: string): OptionValue {
    const option = p.options.find((o) => o.key === key);
    if (!option) throw new Error(`${p.id} has no option "${key}"`);
    const saved = plugins.state(p).options[key];
    return typeof saved === typeof option.default ? saved! : option.default;
  },

  status: (p: Plugin): string => messages.get(p.id) ?? '',
  onStatus(f: () => void): void { changed = f; },

  startAll(): void {
    for (const p of plugins.all()) {
      const s = plugins.state(p);
      if (!s.enabled) continue;
      if (p.thisSessionOnly) save(p, { ...s, enabled: false });
      else start(p);
    }
  },

  setEnabled(p: Plugin, enabled: boolean): void {
    save(p, { ...plugins.state(p), enabled });
    stop(p);
    if (enabled) start(p);
    changed();
  },

  setOption(p: Plugin, key: string, value: OptionValue): void {
    const s = plugins.state(p);
    save(p, { ...s, options: { ...s.options, [key]: value } });
    if (!s.enabled) return;
    const r = running.get(p.id);
    if (r && p.update) return attempt(p, () => p.update!(r.ctx));
    stop(p);
    start(p);
    changed();
  },

  stopAll(): void { plugins.all().forEach(stop); },
};

function save(p: Plugin, state: PluginState): void {
  store.preview({ plugins: { ...store.get().plugins, [p.id]: state } });
}

/** A plugin that fails is stopped and says so. It can't take Tunepane down with it. */
function start(p: Plugin): void {
  const abort = new AbortController();
  const ctx: PluginContext = {
    signal: abort.signal,
    option: <T extends OptionValue>(key: string) => plugins.value(p, key) as T,
    status: (text) => { messages.set(p.id, text); changed(); },
  };
  running.set(p.id, { ctx, abort, cleanup: undefined });
  attempt(p, () => {
    const cleanup = p.start(ctx);
    running.set(p.id, { ctx, abort, cleanup });
  });
}

function attempt(p: Plugin, f: () => void): void {
  try { f(); } catch (e) {
    stop(p);
    messages.set(p.id, `Stopped: ${e instanceof Error ? e.message : String(e)}`);
    changed();
  }
}

function stop(p: Plugin): void {
  const r = running.get(p.id);
  running.delete(p.id);
  messages.delete(p.id);
  if (!r) return;
  r.abort.abort();
  try { r.cleanup?.(); } catch { /* already stopped */ }
}
