import { signIn, signedIn } from '../account';
import { fill, h } from '../dom';
import { listId, makePlaylist, openTile, playlists, playlistSongs, songNames } from '../library';
import { drawQr } from '../qr';
import { fromCode, phoneLink, toCode, type SharedList } from '../share-code';
import { shell } from '../shell-link';
import { native } from '../store';
import type { Page } from './index';

const words = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : 'YouTube Music didn’t answer. Try again in a moment.');
const songs = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'song' : 'songs'}`;
const listIn = (link: string) => /[?&]list=([\w-]+)/.exec(link)?.[1];
const NONE = 'Tunepane couldn’t find any songs there. It may be private or empty.';

/** A button that says "Copied" for a moment. */
function copier(label: string, copy: () => Promise<void>): HTMLButtonElement {
  const b = h('button', { className: 'plain' }, label);
  b.addEventListener('click', () => {
    copy().then(() => 'Copied', () => 'Couldn’t copy').then((said) => { b.textContent = said; setTimeout(() => { b.textContent = label; }, 1500); });
  });
  return b;
}

let wanted: { id: string; title: string } | null = null;
/** Opens this page with a playlist's code already being made. */
export function sharePlaylist(id: string, title: string): void {
  wanted = { id, title };
  shell.show('share');
}

function sharing(signal: AbortSignal): HTMLElement {
  const pick = h('select', { 'aria-label': 'Playlist to share' }, h('option', { value: '' }, signedIn() ? 'Loading your playlists…' : 'Sign in to see yours'));
  const link = h('input', { type: 'text', placeholder: 'Or paste a playlist link', 'aria-label': 'Playlist link', spellcheck: false });
  const out = h('div', { role: 'status' });
  const make = h('button', { className: 'primary' }, 'Make code');
  const chosen = wanted;
  wanted = null;
  if (chosen) fill(pick, h('option', { value: chosen.id }, chosen.title));
  if (signedIn()) {
    playlists().then((all) => {
      const was = pick.value;
      fill(pick, h('option', { value: '' }, all.length ? 'Choose a playlist' : 'No playlists yet'), ...all.map((t) => h('option', { value: listId(t) }, t.title)));
      if (all.some((t) => listId(t) === was)) pick.value = was;
    },
    () => { if (!chosen) fill(pick, h('option', { value: '' }, 'Couldn’t get your playlists')); });
  }
  pick.addEventListener('change', () => { link.value = ''; });

  make.addEventListener('click', () => {
    const pasted = link.value.trim();
    const list = listIn(pasted);
    if (pasted && !list) return fill(out, h('p', {}, 'That link has no playlist in it.'));
    const id = list ? `VL${list}` : pick.value;
    if (!id) return fill(out, h('p', {}, 'Choose a playlist or paste a link first.'));
    make.disabled = true;
    const count = h('p', {}, 'Reading the playlist…');
    fill(out, count);
    const show = async () => {
      const { title, rows, privacy } = await playlistSongs(id, (n) => { count.textContent = `Reading the playlist… ${songs(n)}`; });
      const ids = rows.map((r) => r.id).filter(Boolean);
      if (!ids.length) throw new Error(NONE);
      // YouTube only says who can see it for your own. If it doesn't say, assume nobody else can.
      const open = privacy ? privacy !== 'PRIVATE' : !!list;
      const address = phoneLink(open ? id.slice(2) : null, ids);
      const name = title || pick.selectedOptions[0]?.textContent || 'Playlist';
      const code = toCode({ title: name, ids });
      const squares = await native.qrCode(address);
      const picture = drawQr(squares, `QR code for ${name}`);
      // A phone needs about four pixels a square to read one off a screen.
      picture.style.width = `${Math.max(230, (squares.length + 8) * 4)}px`;
      if (signal.aborted) return;
      const left = rows.length - ids.length;
      fill(out, h('div', { className: 'shared' }, picture, h('div', {},
        h('strong', {}, name), h('p', {}, songs(ids.length)),
        h('p', {}, open ? 'Scan it with a phone to open the playlist.' : `Scan it with a phone to play ${ids.length > 50 ? 'the first 50 songs' : 'the songs'}. The playlist itself stays private.`),
        h('textarea', { readOnly: true, rows: 3, value: code, 'aria-label': 'Playlist code', spellcheck: false, onfocus: (e: Event) => (e.target as HTMLTextAreaElement).select() }),
        h('p', {}, 'Send the code to someone with Tunepane. They paste it below on their own PC.', ids.length > 170 && ' It’s long, so some chats will need it as a file.'),
        left > 0 && h('p', {}, `${songs(left)} left out because YouTube doesn’t have ${left === 1 ? 'it' : 'them'} any more.`),
        h('div', { className: 'actions' },
          copier('Copy code', () => navigator.clipboard.writeText(code)),
          copier('Copy link', () => navigator.clipboard.writeText(address)),
          copier('Copy QR picture', () => navigator.clipboard.write([new ClipboardItem({ 'image/png': new Promise<Blob>((done, fail) => picture.toBlob((b) => (b ? done(b) : fail(new Error())), 'image/png')) })]))))));
    };
    show().catch((e: unknown) => fill(out, h('p', {}, words(e)))).finally(() => { make.disabled = false; });
  });
  if (chosen) make.click();
  return h('div', { className: 'card connect' }, h('h2', {}, 'Share a playlist'), pick, link, h('div', { className: 'actions' }, make), out);
}

function adding(signal: AbortSignal): HTMLElement {
  const box = h('textarea', { rows: 3, placeholder: 'Paste a code or a playlist link', 'aria-label': 'Code or playlist link', spellcheck: false });
  const out = h('div', { role: 'status' });
  let turn = 0;
  let wait = 0;

  const look = async () => {
    const mine = ++turn;
    const old = () => signal.aborted || mine !== turn;
    const pasted = box.value.trim();
    if (!pasted) return fill(out);
    let found: SharedList | null = null;
    try {
      found = fromCode(pasted);
      const list = found ? null : listIn(pasted);
      if (!found && !list) return fill(out, h('p', {}, 'That isn’t a Tunepane code or a playlist link.'));
      if (list) {
        fill(out, h('p', {}, 'Reading the playlist…'));
        const { title, rows } = await playlistSongs(`VL${list}`, () => {});
        found = { title, ids: rows.map((r) => r.id).filter(Boolean) };
        if (!found.ids.length) throw new Error(NONE);
      }
    } catch (e) {
      if (!old()) fill(out, h('p', {}, words(e)));
      return;
    }
    if (old() || !found) return;
    const { ids } = found;
    const name = h('input', { type: 'text', value: found.title || 'Shared playlist', maxLength: 150, 'aria-label': 'Playlist name', spellcheck: false });
    const some = h('ol', {});
    const said = h('p', {});
    const save = h('button', { className: 'primary' }, signedIn() ? 'Save to my playlists' : 'Sign in to save it');
    save.addEventListener('click', () => {
      if (!signedIn()) return signIn();
      save.disabled = true;
      said.textContent = 'Saving…';
      makePlaylist(name.value.trim() || 'Shared playlist', ids, (n) => { said.textContent = `Saving… ${n} of ${ids.length}`; }).then(({ id, added }) => {
        fill(said, added === ids.length ? `Saved with ${songs(added)}. ` : `Saved, but YouTube only took ${added} of ${songs(ids.length)}. `,
          h('button', { className: 'plain', onclick: () => { shell.close(); openTile({ title: '', detail: '', art: '', endpoint: { browseEndpoint: { browseId: `VL${id}` } } }); } }, 'Open it'));
      }, (e: unknown) => { save.disabled = false; said.textContent = `It wasn’t saved. ${words(e)}`; });
    });
    fill(out, name, h('p', {}, songs(ids.length)), some, h('p', {}, 'It’s saved as a private playlist on your account.'), h('div', { className: 'actions' }, save), said);
    // Only a look at what's in it, so nothing's lost if YouTube won't say.
    songNames(ids.slice(0, 5)).then((names) => {
      if (!old()) fill(some, ...names.map((n) => h('li', {}, n)), ids.length > names.length && names.length > 0 && h('p', {}, `and ${ids.length - names.length} more`));
    }, () => {});
  };
  box.addEventListener('input', () => { clearTimeout(wait); wait = window.setTimeout(() => void look(), 250); });
  signal.addEventListener('abort', () => clearTimeout(wait));
  return h('div', { className: 'card connect' }, h('h2', {}, 'Add a shared playlist'), box, out);
}

export const share: Page = (signal) => h('div', {},
  h('h1', {}, 'Code/QR'),
  h('p', { className: 'lead' }, 'Turn a playlist into a code or a QR code, or paste one a friend sent you.'),
  sharing(signal), adding(signal));
