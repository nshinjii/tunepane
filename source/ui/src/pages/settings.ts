import { h, row, toggle } from '../dom';
import { plugins } from '../plugins/manager';
import { shell } from '../shell-link';
import { DEFAULTS, native, store } from '../store';
import type { Page } from './index';

let justReset = false;

export const settings: Page = (signal) => {
  const version = h('p', {}, '');
  const file = h('p', { className: 'path' }, '');
  void native.info().then((i) => {
    if (signal.aborted) return;
    version.textContent = i.version;
    file.textContent = i.settingsFile;
  }).catch(() => { version.textContent = 'Unavailable'; });

  // One button for the whole trip: check, then restart into what was found.
  const updateState = h('p', { role: 'status' }, '');
  const update = h('button', { className: 'plain' }, 'Check for updates');
  let ready = false;
  update.addEventListener('click', async () => {
    update.disabled = true;
    try {
      if (ready) {
        updateState.textContent = 'Installing. Tunepane opens again by itself.';
        await native.updateInstall();
      } else {
        updateState.textContent = 'Checking…';
        const found = await native.updateCheck();
        ready = !!found;
        updateState.textContent = found ? `Tunepane ${found.version} is ready.` : 'You have the newest version.';
        if (found) update.textContent = 'Restart and update';
      }
    } catch (e) { updateState.textContent = String(e); }
    update.disabled = false;
  });

  const reset = h('button', { className: 'plain' }, justReset ? 'Settings reset' : 'Reset settings');
  justReset = false;
  reset.addEventListener('click', () => {
    if (reset.dataset.sure !== '1') {
      reset.dataset.sure = '1';
      reset.textContent = 'Click again to reset';
      return;
    }
    plugins.stopAll();
    // Signing out and deleting your themes aren't part of a reset.
    const { rememberMe, lastSignIn, themes } = store.get();
    store.update({ ...structuredClone(DEFAULTS), rememberMe, lastSignIn, themes });
    // The defaults have plugins switched on: the layout is made of them.
    plugins.startAll();
    justReset = true;
    shell.show('settings');
  });

  return h('div', {},
    h('h1', {}, 'Settings'),
    h('div', { className: 'card' },
      row('Keep playing when I close the window', 'Tunepane stays in the tray by the clock. Quit it from there.',
        toggle('Keep playing when I close the window', store.get().closeToTray, (closeToTray) => store.update({ closeToTray })))),
    h('div', { className: 'card' },
      row('Update automatically', 'New versions download quietly and install when you quit, so your music isn’t interrupted.',
        toggle('Update automatically', store.get().autoUpdate, (autoUpdate) => store.update({ autoUpdate }))),
      h('div', { className: 'row' },
        h('div', {}, h('strong', {}, 'Version'), version, updateState), update)),
    h('div', { className: 'card' },
      h('strong', {}, 'Settings file'), file),
    h('div', { className: 'card' }, row('Start again', 'Goes back to Tunepane’s own look: its theme, its layout and its settings. You stay signed in and keep your saved themes.', reset)));
};
