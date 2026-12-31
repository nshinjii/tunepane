import { signedIn } from '../account';
import { cover, fill, h } from '../dom';
import { addSongs, describe, listId, lookUp, makePlaylist, MOST, openTile, playlists, playlistSongs, type Look, type Tile } from '../library';
import { addList, addTo, ownList, ownTiles, RECENT, type OwnSong } from '../own';
import { fromCode, toCode, type SharedList } from '../share-code';
import { shell } from '../shell-link';
import { matchAll, readLists, type List } from '../transfer';
import type { Page } from './index';
import { openOwn } from './playlist';

const words = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'string' ? e : 'YouTube Music didn’t answer. Try again in a moment.');
const songs = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'song' : 'songs'}`;
const listIn = (link: string) => /[?&]list=([\w-]+)/.exec(link)?.[1];
const NONE = 'Tunepane couldn’t find any songs there. It may be private or empty.';

/** A playlist as a card: four covers, its name and how long it is. The covers fill in once they're known. */
function card(title: string, count: number, ids: string[]): { box: HTMLElement; looks: Promise<Look[]> } {
  const covers = h('span', { className: 'covers', 'aria-hidden': 'true' });
  const looks = lookUp(ids.slice(0, 6)).catch((): Look[] => []);
  void looks.then((all) => fill(covers, ...all.slice(0, 4).map((x) => cover(x.art))));
  return { box: h('div', { className: 'listing' }, covers, h('span', {}, h('strong', {}, title), h('small', {}, songs(count)))), looks };
}
/** The code with a line on what to do with it, for people who've never seen one. Pasting the whole message works. */
const message = (title: string, count: number, code: string) => `🎵 ${title} (${songs(count)})\nCopy this whole message, then press Ctrl+V in Tunepane.\n${code}`;

/** Whether pasting this should offer a playlist. */
export const playlistIn = (text: string): boolean => /tp1\./.test(text) || /^\s*https:\/\/(music|www)\.youtube\.com\/\S*[?&]list=[\w-]+\S*\s*$/.test(text);

/** Reads a playlist and turns it into its code. */
async function read(id: string, called: string, progress: (count: number) => void) {
  if (id.startsWith('own:')) {
    const l = ownList(id.slice(4));
    if (!l?.songs.length) throw new Error('There’s nothing in that playlist.');
    const own = l.songs.map((s) => s.id);
    return { name: l.title, ids: own, privacy: '', left: 0, code: toCode({ title: l.title, ids: own }) };
  }
  const { title, rows, privacy } = await playlistSongs(id, progress);
  const ids = rows.map((r) => r.id).filter(Boolean);
  if (!ids.length) throw new Error(NONE);
  const name = title || called || 'Playlist';
  return { name, ids, privacy, left: rows.length - ids.length, code: toCode({ title: name, ids }) };
}

/** Puts a playlist's code on the clipboard, ready to paste here or send to a friend. */
export function copyPlaylist(id: string, title: string): void {
  shell.notify(`Copying ${title}…`);
  const reading = read(id, title, () => {});
  // Handed over before it's ready: the browser only allows copying right after a click.
  const text = reading.then(({ name, ids, code }) => new Blob([message(name, ids.length, code)], { type: 'text/plain' }));
  navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]).then(() => reading)
    .then(({ name, ids }) => shell.notify(`Copied ${name}, ${songs(ids.length)}. Press Ctrl+V to paste it, or send it to a friend.`))
    // If it was read, it was the clipboard that refused.
    .catch(() => reading.then(() => 'Windows didn’t allow it. Try again', words).then((why) => shell.notify(`Couldn’t copy ${title}. ${why}`)));
}

let pasted = '';
/** Opens this page with a code or link already pasted. Nothing is saved until you say so. */
export function pastePlaylist(text: string): void {
  pasted = text;
  shell.show('share');
}
/** Opens this page ready to save every song in a playlist. */
export const savePlaylist = (list: string): void => (list.startsWith('own:') ? void read(list, '', () => {}).then(({ code }) => pastePlaylist(code), (e: unknown) => shell.notify(words(e))) : pastePlaylist(`https://music.youtube.com/playlist?list=${list.replace(/^VL/, '')}`));

/** For the menu, where the clipboard has to be asked for. */
export function pasteFromClipboard(): void {
  navigator.clipboard.readText().then((text) => {
    if (playlistIn(text)) pastePlaylist(text);
    else shell.notify('There’s no playlist to paste. Right-click one and choose Copy first.');
  }, () => shell.notify('Press Ctrl+V to paste a playlist.'));
}

/** A button that says "Copied" for a moment. */
function copier(label: string, copy: () => Promise<void>, className = 'plain'): HTMLButtonElement {
  const b = h('button', { className }, label);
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
  const pick = h('select', { 'aria-label': 'Playlist to share' });
  const list = (theirs: Tile[]) => {
    const all = [...ownTiles(), ...theirs];
    fill(pick, h('option', { value: '' }, all.length ? 'Choose a playlist' : 'No playlists yet'), ...all.map((t) => h('option', { value: listId(t) }, t.title)));
  };
  const link = h('input', { type: 'text', placeholder: 'Or paste a playlist link', 'aria-label': 'Playlist link', spellcheck: false });
  const out = h('div', { role: 'status' });
  const make = h('button', { className: 'primary' }, 'Share it');
  const chosen = wanted;
  wanted = null;
  list([]);
  const keep = (id: string, title: string) => { if (id && ![...pick.options].some((o) => o.value === id)) pick.append(h('option', { value: id }, title)); pick.value = id; };
  if (chosen) keep(chosen.id, chosen.title);
  if (signedIn()) playlists().then((all) => { const was = pick.selectedOptions[0]; list(all); keep(was?.value ?? '', was?.textContent ?? ''); }, () => {});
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
      const { name, ids, privacy, left, code } = await read(id, pick.selectedOptions[0]?.textContent ?? '', (n) => { count.textContent = `Reading the playlist… ${songs(n)}`; });
      // YouTube only says who can see it for your own. If it doesn't say, assume nobody else can.
      const open = privacy ? privacy !== 'PRIVATE' : !!list;
      if (signal.aborted) return;
      const short = `https://music.youtube.com/playlist?list=${id.slice(2)}`;
      const link = () => copier('Copy link', () => navigator.clipboard.writeText(short), 'primary');
      const act = h('div', { className: 'actions' });
      const note = h('p', {});
      const usual = (className: string) => copier('Copy code', () => navigator.clipboard.writeText(message(name, ids.length, code)), className);
      const opened = (how: string) => { fill(act, link(), usual('plain')); note.textContent = how; };
      if (open) opened('Anyone with the link can open it, on a phone too. In Tunepane, Ctrl+V makes it theirs to keep.');
      else {
        fill(act, usual('primary'));
        note.textContent = 'The code carries the songs themselves, and your playlist stays private. Your friend gets their own copy with Ctrl+V in Tunepane.';
      }
      const long = message(name, ids.length, code).length;
      fill(out, h('div', { className: 'shared' }, card(name, ids.length, ids).box, act, note,
        long > 2000 && h('p', {}, `The code is ${long.toLocaleString()} characters. Discord takes 2,000 in a message, and offers to send longer ones as a file.`),
        left > 0 && h('p', {}, `${songs(left)} left out because YouTube doesn’t have ${left === 1 ? 'it' : 'them'} any more.`)));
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
    let hidden = 0;
    let known: OwnSong[] | null = null;
    let from: string | undefined;
    try {
      found = fromCode(pasted);
      const list = found ? null : listIn(pasted);
      if (!found && !list) return fill(out, h('p', {}, 'That isn’t a Tunepane code or a playlist link.'));
      if (list) {
        const count = h('p', {}, 'Reading the playlist…');
        fill(out, count);
        const { title, rows, listed } = await playlistSongs(`VL${list}`, (n) => { count.textContent = `Reading the playlist… ${songs(n)}`; });
        known = rows.filter((r) => r.id).map(({ id, title, artist, art }) => ({ id, title, artist, art }));
        from = list;
        found = { title, ids: known.map((r) => r.id) };
        hidden = listed - found.ids.length;
        if (!found.ids.length) throw new Error(NONE);
      }
    } catch (e) {
      if (!old()) fill(out, h('p', {}, words(e)));
      return;
    }
    if (old() || !found) return;
    const ids = found.ids.slice(0, MOST);
    const over = found.ids.length - ids.length;
    const name = h('input', { type: 'text', value: found.title || 'Shared playlist', maxLength: 150, 'aria-label': 'Playlist name', spellcheck: false });
    const into = h('select', { 'aria-label': 'Save to' }, h('option', { value: 'new' }, 'A new playlist'), ...ownTiles().filter((t) => listId(t) !== `own:${RECENT}`).map((t) => h('option', { value: listId(t) }, t.title)));
    into.addEventListener('change', () => { name.hidden = !['new', 'yt-new'].includes(into.value); });
    const some = h('ol', { className: 'peek' });
    const { box: about, looks } = card(found.title || 'Shared playlist', found.ids.length, ids);
    // The code has done its job, so it makes way for what's in it.
    box.hidden = true;
    const other = h('button', { className: 'plain', onclick: () => { box.value = ''; box.hidden = false; fill(out); box.focus(); } }, 'Paste another');
    const said = h('p', {});
    const save = h('button', { className: 'primary' }, `Save all ${songs(ids.length)}`);
    // Only for people who signed in and want it in their YouTube account as well.
    if (signedIn()) {
      const group = h('optgroup', { label: 'In your YouTube account' }, h('option', { value: 'yt-new' }, 'A new YouTube playlist'));
      into.append(group);
      playlists().then((all) => group.append(...all.filter((t) => !/^VL(LM|SE|RD)/.test(listId(t))).map((t) => h('option', { value: listId(t) }, t.title))), () => {});
    }
    save.addEventListener('click', () => {
      const to = into.value;
      const called = name.hidden ? into.selectedOptions[0]!.textContent! : name.value.trim() || 'Shared playlist';
      for (const x of [save, into, name]) x.disabled = true;
      const progress = (n: number) => { said.textContent = `Saving… ${n.toLocaleString()} of ${ids.length.toLocaleString()}. You can keep listening, but leave Tunepane open.`; };
      progress(0);
      const here = async () => {
        const all = known?.slice(0, MOST) ?? await describe(ids, progress);
        if (!all.length) throw new Error('YouTube Music doesn’t have any of these songs any more.');
        if (to === 'new') return { open: `own:${await addList(called, all, from)}`, added: all.length };
        await addTo(to.slice(4), all);
        return { open: to, added: all.length };
      };
      const youtube = async () => {
        if (to === 'yt-new') { const { id, added } = await makePlaylist(called, ids, progress); return { open: `VL${id}`, added }; }
        const added = await addSongs(to.slice(2), ids, progress);
        if (!added) throw new Error('YouTube Music didn’t take any of the songs. It has to be a playlist you made.');
        return { open: to, added };
      };
      const doing = to === 'new' || to.startsWith('own:') ? here() : youtube();
      doing.then(({ open, added }) => {
        const result = added === ids.length ? `Saved ${songs(added)} to ${called}.` : `Saved ${added.toLocaleString()} of ${songs(ids.length)} to ${called}. YouTube doesn’t have the rest.`;
        fill(said, `${result} `, h('button', { className: 'plain', onclick: () => { if (open.startsWith('own:')) return openOwn(open.slice(4)); shell.close(); openTile({ title: '', detail: '', art: '', endpoint: { browseEndpoint: { browseId: open } } }); } }, 'Open it'));
        if (signal.aborted) shell.notify(result);
      }, (e: unknown) => {
        for (const x of [save, into, name]) x.disabled = false;
        said.textContent = `It wasn’t saved. ${words(e)}`;
        if (signal.aborted) shell.notify(`${called} wasn’t saved. ${words(e)}`);
      });
    });
    fill(out, about, some,
      hidden > 0 && h('p', {}, `YouTube counts ${(hidden + found.ids.length).toLocaleString()}, but ${hidden === 1 ? '1 is' : `${hidden.toLocaleString()} are`} deleted, private or not available to you.`), over > 0 && h('p', {}, `A playlist holds ${songs(MOST)}, so the last ${over.toLocaleString()} won’t fit.`),
      into, name, h('p', {}, 'It’s private: only you can see it. It shows up in Your Library, on the left.'), h('div', { className: 'actions' }, save, other), said);
    void looks.then((all) => {
      if (!old()) fill(some, ...all.map((x) => h('li', {}, cover(x.art), h('span', {}, h('strong', {}, x.title), h('small', {}, x.artist)))), all.length > 0 && ids.length > all.length && h('li', {}, h('small', {}, `and ${(ids.length - all.length).toLocaleString()} more`)));
    });
  };
  box.addEventListener('input', () => { clearTimeout(wait); wait = window.setTimeout(() => void look(), 250); });
  signal.addEventListener('abort', () => clearTimeout(wait));
  const whole = h('div', { className: 'card connect' }, h('h2', {}, 'Save a playlist'), box, out);
  if (pasted) {
    box.value = pasted;
    pasted = '';
    void look();
    requestAnimationFrame(() => whole.scrollIntoView({ block: 'center' }));
  }
  return whole;
}

function moving(signal: AbortSignal): HTMLElement {
  const file = h('input', { type: 'file', accept: '.csv,.json,.txt', 'aria-label': 'Playlist file', hidden: true });
  const choose = h('button', { className: 'primary', onclick: () => file.click() }, 'Choose a file');
  const out = h('div', { role: 'status' });

  const start = async (list: List) => {
    const stop = new AbortController();
    signal.addEventListener('abort', () => stop.abort(), { signal: stop.signal });
    const count = h('p', {});
    const progress = (n: number) => { count.textContent = `Finding ${list.name} on YouTube Music… ${n.toLocaleString()} of ${list.songs.length.toLocaleString()}`; };
    progress(0);
    fill(out, count, h('div', { className: 'actions' }, h('button', { className: 'plain', onclick: () => { stop.abort(); fill(out); } }, 'Stop')));
    const all = await matchAll(list.songs, progress, stop.signal);
    if (stop.signal.aborted) return;
    const unsure = all.filter((m) => m.got && !m.sure);
    const missing = all.filter((m) => !m.got);
    const keep = new Set(all.filter((m) => m.got));
    const go = h('button', { className: 'primary' }, '');
    const label = () => { go.textContent = `Continue with ${songs(keep.size)}`; go.disabled = !keep.size; };
    label();
    go.addEventListener('click', () => pastePlaylist(toCode({ title: list.name, ids: all.filter((m) => keep.has(m)).map((m) => m.got!.id) })));
    fill(out, h('p', {}, `Found ${(all.length - unsure.length - missing.length).toLocaleString()} of ${songs(all.length)}.`),
      unsure.length > 0 && h('details', { open: unsure.length <= 20 }, h('summary', {}, `${unsure.length} to check: untick any that are wrong`), h('ul', { className: 'checks' }, ...unsure.map((m) => {
        const box = h('input', { type: 'checkbox', checked: true });
        box.addEventListener('change', () => { if (box.checked) keep.add(m); else keep.delete(m); label(); });
        return h('li', {}, h('label', {}, box, h('span', {}, h('strong', {}, `${m.want.title}, ${m.want.artist}`), h('small', {}, `Closest: ${m.got!.title}, ${m.got!.artist}`))));
      }))),
      missing.length > 0 && h('details', {}, h('summary', {}, `${missing.length} not on YouTube Music`), h('ul', {}, ...missing.map((m) => h('li', {}, `${m.want.title}, ${m.want.artist}`)))),
      h('div', { className: 'actions' }, go));
  };
  const run = (l: List) => void start(l).catch((e: unknown) => { if (!signal.aborted) fill(out, h('p', {}, words(e))); });

  file.addEventListener('change', async () => {
    const [f] = file.files ?? [];
    file.value = '';
    if (!f) return;
    let lists: List[] = [];
    try { if (f.size < 50_000_000) lists = readLists(await f.text(), f.name); } catch { /* Said below. */ }
    if (signal.aborted) return;
    if (!lists.length) return fill(out, h('p', {}, 'Tunepane couldn’t find any songs in that file.'));
    if (lists.length === 1) return run(lists[0]!);
    const pick = h('select', { 'aria-label': 'Playlist to bring over' }, ...lists.map((l, i) => h('option', { value: String(i) }, `${l.name} (${songs(l.songs.length)})`)));
    fill(out, h('p', {}, `That file has ${lists.length} playlists.`), pick, h('div', { className: 'actions' }, h('button', { className: 'primary', onclick: () => run(lists[Number(pick.value)]!) }, 'Find its songs')));
  });
  return h('div', { className: 'card connect' }, h('h2', {}, 'Bring a playlist from Spotify'),
    h('p', {}, 'Go to exportify.app, sign in with Spotify and export a playlist. Then choose the file here, and Tunepane finds its songs on YouTube Music.'),
    h('p', {}, 'The playlist file from Spotify’s own “Download your data” page works too, and so does a list with one “Artist - Song” on each line.'),
    file, h('div', { className: 'actions' }, choose), out);
}

export const share: Page = (signal) => h('div', {},
  h('h1', {}, 'Playlists'),
  h('p', { className: 'lead' }, 'Save a whole playlist as your own, share one with a friend, or bring one over from Spotify.'),
  adding(signal), sharing(signal), moving(signal));
