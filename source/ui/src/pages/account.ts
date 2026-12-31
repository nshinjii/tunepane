import { readAccount, signIn, signedIn } from '../account';
import { h, row, toggle } from '../dom';
import { native, store } from '../store';
import type { Page } from './index';

export const account: Page = (signal) => {
  const remember = h('div', { className: 'card' },
    row('Remember me and sign in automatically',
      'Keeps you signed in between launches. Switch off to be signed out each time Tunepane quits.',
      toggle('Remember me', store.get().rememberMe, (rememberMe) => store.update({ rememberMe }))));
  const privacy = h('p', { className: 'lead' },
    'You sign in on Google’s own page. Tunepane never sees your password, and your session stays in the browser engine’s encrypted storage on this PC, separate from settings and plugins.');

  if (!signedIn()) {
    return h('div', {},
      h('h1', {}, 'Account'),
      h('div', { className: 'card' },
        row('Not signed in', 'You can listen without an account. Sign in to see your library and playlists.',
          h('button', { className: 'primary', onclick: signIn }, 'Sign in with Google'))),
      remember, privacy);
  }

  const photo = h('img', { alt: '', className: 'photo', hidden: true });
  const name = h('strong', {}, 'Signed in');
  const handle = h('p', {}, 'Loading your details…');
  void readAccount().then((a) => {
    if (signal.aborted) return;
    if (a.name) name.textContent = a.name;
    handle.textContent = a.handle || (a.name ? '' : 'YouTube Music didn’t share your name.');
    if (a.photo) { photo.src = a.photo; photo.hidden = false; }
  });

  const last = store.get().lastSignIn;
  const error = h('p', { className: 'status', role: 'alert' });
  const signOut = h('button', { className: 'plain' }, 'Sign out');
  signOut.addEventListener('click', () => {
    if (signOut.dataset.sure !== '1') {
      signOut.dataset.sure = '1';
      signOut.textContent = 'Click again to sign out';
      return;
    }
    signOut.disabled = true;
    signOut.textContent = 'Signing out…';
    native.signOut().catch((e: unknown) => {
      signOut.disabled = false;
      error.textContent = `Couldn’t sign out: ${String(e)}`;
    });
  });
  return h('div', {},
    h('h1', {}, 'Account'),
    h('div', { className: 'card person' }, photo, h('div', {}, name, handle)),
    h('div', { className: 'card' },
      row('Status', 'Connected'),
      row('Last sign-in', last ? new Date(last).toLocaleString() : 'Unknown'),
      h('div', { className: 'actions' },
        h('button', { className: 'plain', onclick: signIn }, 'Reconnect account'), signOut),
      error),
    remember, privacy);
};
