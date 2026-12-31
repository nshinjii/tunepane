// Your playlists, and the songs you played last.
import { signedIn } from './account';
import { advert, onSong, song } from './player';

export interface Tile { title: string; detail: string; art: string; endpoint: object }

/** A playlist's ID, or nothing for a song. */
export const listId = (t: Tile): string => {
  const { own, browseEndpoint } = t.endpoint as { own?: string; browseEndpoint?: { browseId?: string } };
  return own ? `own:${own}` : browseEndpoint?.browseId ?? '';
};

interface App extends HTMLElement {
  networkManager?: { fetch(path: string, body: object): Promise<unknown> };
}

/** Opens a playlist or plays a song through YouTube Music's own router, so music never stops. */
export function openTile(t: Tile): void {
  document.querySelector('ytmusic-app')?.dispatchEvent(
    new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint: t.endpoint } }));
}

interface Runs { runs?: { text: string }[] }
interface Item {
  title?: Runs;
  subtitle?: Runs;
  navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
  thumbnailRenderer?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: { url: string }[] } } };
}
const join = (r?: Runs) => r?.runs?.map((x) => x.text).join('') ?? '';

/** The page makes the request itself, so Tunepane never handles your session. */
export async function playlists(): Promise<Tile[]> {
  if (!signedIn()) return [];
  const out: Tile[] = [];
  const walk = (v: unknown): void => {
    if (typeof v !== 'object' || !v) return;
    const item = (v as { musicTwoRowItemRenderer?: Item }).musicTwoRowItemRenderer;
    if (!item) return Object.values(v).forEach(walk);
    const browseId = item.navigationEndpoint?.browseEndpoint?.browseId;
    if (!browseId?.startsWith('VL')) return; // "New playlist" is in the same list.
    out.push({
      title: join(item.title), detail: join(item.subtitle), endpoint: { browseEndpoint: { browseId } },
      art: item.thumbnailRenderer?.musicThumbnailRenderer?.thumbnail?.thumbnails?.[0]?.url ?? '',
    });
  };
  let page = await post('/browse', { browseId: 'FEmusic_liked_playlists' });
  walk(page);
  // A couple of dozen come at a time.
  for (let i = 0; i < 40; i++) {
    const more = nextPage(page);
    if (!more) break;
    page = await post('/browse', { continuation: more }).catch(() => null);
    const before = out.length;
    walk(page);
    if (out.length === before) break;
  }
  return out;
}

/** The ticket for the next page, in either of the two forms YouTube uses. */
function nextPage(page: unknown): string {
  const old = find(page, 'nextContinuationData') as { continuation?: string } | undefined;
  return old?.continuation ?? /"token":"([^"]+)"/.exec(JSON.stringify(find(page, 'continuationItemRenderer') ?? null))?.[1] ?? '';
}

const CHANGED = 'byco-library';
/** Tells every list of playlists to look again. `here` when only what's on this PC changed, so YouTube needn't be asked. */
export const libraryChanged = (here = false): void => { window.dispatchEvent(new CustomEvent(CHANGED, { detail: here })); };
export const onLibraryChanged = (f: (here: boolean) => void, signal: AbortSignal): void => window.addEventListener(CHANGED, (e) => f(!!(e as CustomEvent<boolean>).detail), { signal });

// Kept in the page's own storage on this PC, which signing out clears.
const KEY = 'byco-recent';
export const KEEP = 50;

export function recentSongs(): Tile[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(all) ? all as Tile[] : [];
  } catch { return []; }
}

/** The song a tile plays, or nothing for a playlist. */
export const songIn = (t: Tile): string => (t.endpoint as { watchEndpoint?: { videoId?: string } }).watchEndpoint?.videoId ?? '';
export function clearRecent(): void { localStorage.removeItem(KEY); libraryChanged(true); }

/** Remembers songs as they play. */
export function rememberSongs(signal: AbortSignal): void {
  let last = '';
  onSong(({ now }) => {
    const s = song();
    if (!s || advert() || s.id === last) return;
    if (now && now.id !== s.id) return; // The queue is still catching up.
    last = s.id;
    const tile: Tile = { title: now?.title ?? s.title, detail: now?.artist ?? s.artist, art: now?.art ?? '', endpoint: { watchEndpoint: { videoId: s.id } } };
    const rest = recentSongs().filter((t) => songIn(t) !== s.id);
    localStorage.setItem(KEY, JSON.stringify([tile, ...rest].slice(0, KEEP)));
    libraryChanged(true);
  }, signal);
}

export interface Row { number: number; id: string; art: string; title: string; artist: string; album: string; length: string }

interface ListItem {
  playlistItemData?: { videoId?: string };
  navigationEndpoint?: { browseEndpoint?: { browseId?: string } };
  thumbnail?: { musicThumbnailRenderer?: { thumbnail?: { thumbnails?: { url: string }[] } } };
  flexColumns?: { musicResponsiveListItemFlexColumnRenderer?: { text?: Runs } }[];
  fixedColumns?: { musicResponsiveListItemFixedColumnRenderer?: { text?: Runs } }[];
}

export async function post(path: string, body: object): Promise<unknown> {
  const manager = document.querySelector<App>('ytmusic-app')?.networkManager;
  if (!manager) throw new Error('YouTube Music isn’t ready yet. Try again in a moment.');
  return manager.fetch(path, body);
}

/** Every song in a playlist. The page asks for them, a hundred or so at a time. */
export async function playlistSongs(browseId: string, progress: (count: number) => void): Promise<{ title: string; rows: Row[]; privacy: string; listed: number }> {
  const ask = (body: object) => post('/browse', body);
  const rows: Row[] = [];
  let more = '';
  const read = (items: unknown[]) => {
    more = '';
    for (const x of items as { musicResponsiveListItemRenderer?: ListItem; continuationItemRenderer?: unknown }[]) {
      const token = /"token":"([^"]+)"/.exec(JSON.stringify(x.continuationItemRenderer ?? null))?.[1];
      if (token) more = token;
      const item = x.musicResponsiveListItemRenderer;
      if (!item) continue;
      const column = (i: number) => join(item.flexColumns?.[i]?.musicResponsiveListItemFlexColumnRenderer?.text);
      rows.push({
        number: rows.length + 1, id: item.playlistItemData?.videoId ?? '', art: item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.[0]?.url ?? '', title: column(0), artist: column(1), album: column(2),
        length: join(item.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text),
      });
    }
    progress(rows.length);
  };
  const first = await ask({ browseId });
  // Suggested songs come in a different kind of shelf, so they're left out.
  const shelf = find(first, 'musicPlaylistShelfRenderer') as { contents?: unknown[] } | undefined;
  read(shelf?.contents ?? []);
  const header = find(first, 'musicResponsiveHeaderRenderer') as { title?: Runs; secondSubtitle?: Runs } | undefined;
  // YouTube's own count still has the songs that were deleted since. Only understood in English.
  const listed = Number(/([\d,]+) (?:tracks|songs)\b/.exec(join(header?.secondSubtitle))?.[1]?.replace(/,/g, '') ?? 0);
  const privacy = find(first, 'privacy');
  for (let page = 0; more && page < 100; page++) {
    const before = rows.length;
    const next = find(await ask({ continuation: more }), 'continuationItems') as unknown[] | undefined;
    read(next ?? []);
    if (rows.length === before) break;
  }
  return { title: join(header?.title), rows, privacy: typeof privacy === 'string' ? privacy : '', listed };
}

export interface Look { id: string; title: string; artist: string; art: string }
interface QueueSongData { playlistPanelVideoRenderer?: { videoId?: string; title?: Runs; shortBylineText?: Runs; thumbnail?: { thumbnails?: { url: string }[] } }; playlistPanelVideoWrapperRenderer?: { primaryRenderer?: QueueSongData } }
/** Names and covers for up to a hundred songs. */
export async function lookUp(ids: string[]): Promise<Look[]> {
  const { queueDatas = [] } = await post('/music/get_queue', { videoIds: ids }) as { queueDatas?: { content?: QueueSongData }[] };
  return queueDatas.flatMap(({ content }) => {
    // A song that has a video comes as a pair.
    const s = content?.playlistPanelVideoRenderer ?? content?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
    return s?.videoId && join(s.title) ? [{ id: s.videoId, title: join(s.title), artist: join(s.shortBylineText), art: s.thumbnail?.thumbnails?.[0]?.url ?? '' }] : [];
  });
}
/** The same for any number. Songs YouTube no longer has are left out. */
export async function describe(ids: string[], progress: (done: number) => void): Promise<Look[]> {
  const out: Look[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    for (let go = 0; ; go++) {
      try { out.push(...await lookUp(ids.slice(i, i + 100))); break; } catch (e) {
        if (go === 2) throw e;
        await new Promise((r) => setTimeout(r, 1000 * 2 ** go));
      }
    }
    progress(Math.min(i + 100, ids.length));
  }
  return out;
}

export interface Found { id: string; title: string; artist: string; art: string }
export interface FoundList { id: string; title: string; detail: string; art: string }
const rowsIn = (page: unknown, most: number): ListItem[] => {
  const out: ListItem[] = [];
  const walk = (v: unknown): void => {
    if (typeof v !== 'object' || !v || out.length === most) return;
    const item = (v as { musicResponsiveListItemRenderer?: ListItem }).musicResponsiveListItemRenderer;
    if (item) out.push(item); else Object.values(v).forEach(walk);
  };
  walk(page);
  return out;
};
const column = (item: ListItem, i: number) => join(item.flexColumns?.[i]?.musicResponsiveListItemFlexColumnRenderer?.text);
const artOf = (item: ListItem) => item.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.[0]?.url ?? '';
/** The first few songs YouTube Music finds. */
export async function findSong(query: string, most = 5): Promise<Found[]> {
  // This filter asks for songs only: no videos, albums or people.
  return rowsIn(await post('/search', { query, params: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D' }), most).flatMap((x) => (
    x.playlistItemData?.videoId ? [{ id: x.playlistItemData.videoId, title: column(x, 0), artist: column(x, 1).split(' • ')[0] ?? '', art: artOf(x) }] : []));
}
/** Public playlists people have made. */
export async function findPlaylists(query: string, most = 6): Promise<FoundList[]> {
  return rowsIn(await post('/search', { query, params: 'EgeKAQQoAEABagoQAxAEEAoQCRAF' }), most).flatMap((x) => {
    const id = x.navigationEndpoint?.browseEndpoint?.browseId;
    return id?.startsWith('VL') ? [{ id: id.slice(2), title: column(x, 0), detail: column(x, 1), art: artOf(x) }] : [];
  });
}

/** The most YouTube lets one playlist hold. */
export const MOST = 5000;
const AT_ONCE = 100;
const rest = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** YouTube's answer to a bad request, such as a song it no longer has. Not a lost connection. */
const refused = (e: unknown) => { const code = (find(e, 'code') as number | undefined) ?? 0; return code === 400 || code === 404 || code === 409; };

/** Adds these and says how many went in. A group that's refused is halved until only the bad song is left out. */
async function add(id: string, some: string[]): Promise<number> {
  for (let go = 0; ; go++) {
    try {
      // Without the option, one song that's in there twice stops the whole group.
      const done = await post('/browse/edit_playlist', { playlistId: id, actions: some.map((addedVideoId) => ({ action: 'ACTION_ADD_VIDEO', addedVideoId, dedupeOption: 'DEDUPE_OPTION_SKIP' })) }) as { status?: string };
      if (done?.status === 'STATUS_SUCCEEDED') return some.length;
      break;
    } catch (e) {
      if (refused(e)) break;
      if (go === 3) throw e;
      await rest(1000 * 2 ** go); // Asked too quickly, or the connection dropped.
    }
  }
  if (some.length === 1) return 0;
  const half = some.length >> 1;
  return await add(id, some.slice(0, half)) + await add(id, some.slice(half));
}

/** Adds songs in order, however many. If it has to stop early, `added` says how far it got. */
export async function addSongs(id: string, ids: string[], progress: (done: number) => void): Promise<number> {
  let added = 0;
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    try { added += await add(id, ids.slice(i, i + AT_ONCE)); } catch (e) {
      if (added) break;
      throw e;
    }
    progress(Math.min(i + AT_ONCE, ids.length));
  }
  libraryChanged();
  return added;
}

/** Makes a private playlist on your account. */
export async function makePlaylist(title: string, ids: string[], progress: (done: number) => void): Promise<{ id: string; added: number }> {
  const { playlistId: id } = await post('/playlist/create', { title, privacyStatus: 'PRIVATE' }) as { playlistId?: string };
  if (!id) throw new Error('YouTube Music didn’t make the playlist.');
  try {
    const added = await addSongs(id, ids, progress);
    if (added) return { id, added };
    throw new Error('YouTube Music didn’t take any of the songs.');
  } catch (e) {
    await deletePlaylist(id).catch(() => {}); // Only ever the empty one made above.
    throw e;
  }
}

/** Whether it's one you made, so one you can delete. */
export async function isMine(browseId: string): Promise<boolean> {
  const page = await post('/browse', { browseId });
  return !!(find(page, 'musicEditablePlaylistDetailHeaderRenderer') ?? find(page, 'musicPlaylistEditHeaderRenderer'));
}

/** Gone for good, from your YouTube account too. */
export async function deletePlaylist(id: string): Promise<void> {
  await post('/playlist/delete', { playlistId: id });
  libraryChanged();
}
/** Takes someone else's playlist out of your library. */
export async function forgetPlaylist(id: string): Promise<void> {
  await post('/like/removelike', { target: { playlistId: id } });
  libraryChanged();
}

/** The first value with this name, however deep it is. */
function find(v: unknown, name: string): unknown {
  if (typeof v !== 'object' || !v) return undefined;
  if (name in v) return (v as Record<string, unknown>)[name];
  for (const x of Object.values(v)) {
    const found = find(x, name);
    if (found !== undefined) return found;
  }
  return undefined;
}
