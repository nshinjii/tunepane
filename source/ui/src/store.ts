import { invoke } from '@tauri-apps/api/core';
import type { OwnList } from './own';
import type { Theme } from './theme/theme';

export type OptionValue = string | number | boolean;
export interface PluginState { enabled: boolean; options: Record<string, OptionValue> }
export interface Settings {
  /** The theme in use: a built-in one or one of `themes`. */
  theme: string;
  themes: Theme[];
  closeToTray: boolean;
  autoUpdate: boolean;
  lowRam: boolean;
  rememberMe: boolean;
  lastSignIn: number | null;
  plugins: Record<string, PluginState>;
  /** Addresses of other people's catalogues. */
  catalogues: string[];
  /** Which layout this copy has been given. Rust sets it. */
  look: number;
}
export interface PerfStats { memoryBytes: number; cpuPercent: number; processes: number; /** Started in Low RAM Mode. Null where that makes no difference. */ lean: boolean | null }
export interface Now {
  id: string; title: string; artist: string; album: string; art: string;
  duration: number; position: number; playing: boolean; volume: number; at: number;
}
export interface Address { port: number; key: string; network: string | null; code: boolean[][] }
/** A plugin file. Its code reaches the page only as "is there any". */
export interface Addon {
  id: string; name: string; author: string; description: string; version: string;
  permissions: ('control' | 'notify' | 'look')[]; options: { key: string }[]; css: string; code: string;
}
export interface Installed { addon: Addon; source: string }
type Service = 'lastfm' | 'listenbrainz';
export interface AppInfo { version: string; settingsFile: string }

export const native = {
  perf: () => invoke<PerfStats>('perf_stats'),
  restart: () => invoke<void>('app_restart'),
  signOut: () => invoke<void>('sign_out'),
  info: () => invoke<AppInfo>('app_info'),
  saveWallpaper: (data: string) => invoke<string>('wallpaper_save', { data }),
  loadWallpaper: (id: string) => invoke<string>('wallpaper_load', { id }),
  /** Sent as plain bytes: as text a video would take far more memory. */
  saveVideo: (data: Uint8Array) => invoke<string>('video_save', data),
  loadVideo: (id: string) => invoke<ArrayBuffer>('video_load', { id }),
  exportFile: (name: string, contents: string) => invoke<string>('file_export', { name, contents }),
  historyGet: () => invoke<Record<string, never> | null>('history_get'),
  historySet: (history: object | null) => invoke<void>('history_set', { history }),
  /** Fails if the file is there but can't be read, so it's never mistaken for empty. */
  playlistsGet: () => invoke<{ lists: OwnList[] } | null>('playlists_get'),
  playlistsSet: (playlists: { lists: OwnList[] }) => invoke<void>('playlists_set', { playlists }),
  nowPlaying: (now: Now) => invoke<void>('now_playing', { now }),
  notifySong: (title: string, artist: string) => invoke<void>('notify_song', { title, artist }),
  serverStart: (port: number, network: boolean) => invoke<Address>('server_start', { port, network }),
  serverStop: (newKey: boolean) => invoke<void>('server_stop', { newKey }),
  discordSet: (appId: string) => invoke<void>('discord_set', { appId }),
  discordProblem: () => invoke<string>('discord_problem'),
  accounts: () => invoke<Record<Service, boolean>>('accounts'),
  accountForget: (service: Service) => invoke<void>('account_forget', { service }),
  listenbrainzConnect: (token: string) => invoke<string>('listenbrainz_connect', { token }),
  lastfmBegin: (key: string, sharedSecret: string) => invoke<void>('lastfm_begin', { key, sharedSecret }),
  lastfmFinish: () => invoke<string>('lastfm_finish'),
  listened: (service: Service, listen: object, done: boolean) => invoke<void>('listened', { service, listen, done }),
  shortcutsSet: (shortcuts: { keys: string; action: string }[]) => invoke<string[]>('shortcuts_set', { shortcuts }),
  addonCheck: (text: string) => invoke<Addon>('addon_check', { text }),
  addonList: () => invoke<Installed[]>('addon_list'),
  addonInstall: (text: string, source: string) => invoke<void>('addon_install', { text, source }),
  addonRemove: (id: string) => invoke<void>('addon_remove', { id }),
  addonStart: (id: string, options: object, now: Now) => invoke<void>('addon_start', { id, options, now }),
  addonStop: (id: string) => invoke<void>('addon_stop', { id }),
  /** Only for Tunepane's own kinds of file. Rust refuses anything else. */
  fetch: (url: string) => invoke<string>('market_fetch', { url }),
  windowAct: (action: 'drawn' | 'drag' | 'minimize' | 'maximize' | 'close' | 'look') => invoke<boolean>('window_act', { action }),
  miniSet: (on: boolean) => invoke<void>('mini_set', { on }),
  /** Downloads a new version if there is one. Installs nothing. */
  updateCheck: () => invoke<{ version: string } | null>('update_check'),
  /** Closes Tunepane, so it only answers when something went wrong. */
  updateInstall: () => invoke<void>('update_install'),
  miniDrag: () => invoke<void>('mini_drag'),
  exportTheme: (name: string, contents: string) => invoke<string>('theme_export', { name, contents }),
};

/** The same as in core/src/settings.rs. */
export const DEFAULTS: Settings = {
  theme: 'byco',
  themes: [],
  closeToTray: true,
  autoUpdate: true,
  lowRam: false,
  rememberMe: true,
  lastSignIn: null,
  plugins: Object.fromEntries(['hide-recommendations', 'library-sidebar', 'now-playing-sidebar', 'compact-player', 'next-song-preview', 'album-colours']
    .map((id) => [id, { enabled: true, options: {} }])),
  catalogues: [],
  look: 2,
};

let current: Settings = structuredClone(DEFAULTS);
const listeners = new Set<(s: Settings) => void>();
let onError: (message: string) => void = () => {};
let saving: Promise<void> = Promise.resolve();
let later = 0;

export const store = {
  get: (): Readonly<Settings> => current,

  async load(): Promise<void> {
    current = { ...structuredClone(DEFAULTS), ...(await invoke<Settings>('settings_get')) };
  },

  /** Applies at once and saves. Saves run one after another so the newest always wins. */
  update(change: Partial<Settings>): void {
    store.preview(change);
    store.flush();
  },

  /** Applies at once and saves shortly after the last change, for sliders and typing. */
  preview(change: Partial<Settings>): void {
    current = { ...current, ...change };
    listeners.forEach((f) => f(current));
    clearTimeout(later);
    later = window.setTimeout(store.flush, 400);
  },

  flush(): void {
    if (!later) return;
    clearTimeout(later);
    later = 0;
    const settings = current;
    saving = saving
      .then(() => invoke<void>('settings_set', { settings }))
      .catch((e: unknown) => onError(String(e)));
  },

  /** Saves now, and waits until it's on disk. */
  async saved(): Promise<void> { store.flush(); await saving; },

  subscribe(f: (s: Settings) => void): () => void {
    listeners.add(f);
    return () => { listeners.delete(f); };
  },
  onSaveError(f: (message: string) => void): void { onError = f; },
};
