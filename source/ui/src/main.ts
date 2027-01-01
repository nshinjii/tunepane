import { signedIn } from './account';
import { h } from './dom';
import { tidyOldPages } from './tidy';
import { watchForUpdates } from './updates';
import { command, media, seek, setVolume, type Command } from './player';
import { asPlugin, heard } from './market/addons';
import { mountFrame } from './frame';
import { logo } from './logo';
import { go } from './music';
import pageCss from './page.css';
import { applyTheme, onThemeError } from './theme/apply';
import { DEFAULT_THEME } from './theme/theme';
import { plugins } from './plugins/manager';
import { declineOffers, ownStats } from './popups';
import { loadOwn, ownProblem } from './own';
import { mountSave } from './save';
import { createShell } from './shell';
import { mountMiniKey, toggleMini } from './visuals/mini';
import { mountStageKey } from './visuals/stage';
import { mountStrip } from './visuals/strip';
import { native, store, type Settings } from './store';

declare global {
  interface Window { __byco?: { command(c: Command | 'defaultTheme'): void; hidden(hidden: boolean): void; seek(to: number): void; volume(to: number): void; mini(): void; playing(on: boolean): void; addon(id: string, kind: string, text: string): void } }
}

// Runs at the start of every page the window loads, so check this is the music page
// itself: never Google's sign-in, and never a frame.
if (location.origin === 'https://music.youtube.com' && window.top === window && !window.__byco) {
  window.__byco = {
    // The tray's way back if a theme makes the window unusable.
    command: (c) => (c === 'defaultTheme' ? store.update({ theme: DEFAULT_THEME }) : command(c)),
    seek,
    volume: setVolume,
    mini: toggleMini,
    playing: (on) => { if (media()?.paused === on) command('toggle'); },
    addon: heard,
    hidden: (hidden) => document.documentElement.classList.toggle('byco-hidden', hidden),
  };
  addStyles();
  // Before the rest, so a slow page can still be moved and closed.
  whenBody(mountFrame);
  whenReady(() => void boot());
}

function addStyles(): void {
  if (!document.documentElement) {
    new MutationObserver((_, o) => {
      if (document.documentElement) { o.disconnect(); addStyles(); }
    }).observe(document, { childList: true });
    return;
  }
  const style = document.createElement('style');
  style.textContent = pageCss;
  (document.head ?? document.documentElement).append(style);
}

function whenBody(f: () => void): void {
  if (document.body) return f();
  const wait = new MutationObserver(() => { if (document.body) { wait.disconnect(); f(); } });
  wait.observe(document, { childList: true, subtree: true });
}

/** Once YouTube Music has drawn its top bar and menu. */
function whenReady(f: () => void): void {
  const ready = () => document.querySelector('ytmusic-nav-bar .left-content') && document.querySelector('ytmusic-guide-entry-renderer');
  const check = () => (ready() ? f() : void setTimeout(check, 100));
  check();
}

async function boot(): Promise<void> {
  let failed = '';
  try { await store.load(); } catch (e) { failed = `Couldn’t load your settings: ${String(e)}`; }
  store.subscribe(apply);

  const shell = createShell();
  store.onSaveError((m) => shell.notify(m));
  onThemeError((m) => shell.notify(m));
  document.body.append(shell.root);
  apply(store.get());
  document.querySelector('ytmusic-nav-bar .left-content')?.append(
    h('div', { id: 'byco-wordmark', onclick: () => go('home') }, logo()));
  if (failed) return shell.notify(failed);

  noteSignIn();
  await loadOwn();
  if (ownProblem()) shell.notify(ownProblem());
  declineOffers();
  ownStats();
  mountSave();
  // One damaged add-on mustn't keep the rest from starting.
  await native.addonList().then((all) => plugins.setInstalled(all.map(asPlugin)), (e) => shell.notify(`Couldn’t load your add-ons: ${String(e)}`));
  plugins.startAll();
  mountStrip();
  mountStageKey();
  mountMiniKey();
  // A reload loses the mini player's page, so put the window back too.
  void native.miniSet(false);
  tidyOldPages();
  watchForUpdates((m) => shell.notify(m));
  sessionStorage.setItem('byco-started', '1');
}

function apply(s: Settings): void {
  document.documentElement.classList.toggle('byco-low-ram', s.lowRam);
  applyTheme(s);
}

/** Records when a sign-in happened, and forgets it on sign-out. */
function noteSignIn(): void {
  const last = store.get().lastSignIn;
  if (signedIn() && !last) store.update({ lastSignIn: Date.now() });
  else if (!signedIn() && last) store.update({ lastSignIn: null });
}
