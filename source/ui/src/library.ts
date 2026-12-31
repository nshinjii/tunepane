// Your playlists, and the songs you played last.
import { signedIn } from './account';
import { advert, onSong, song } from './player';

export interface Tile { title: string; detail: string; art: string; endpoint: object }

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
  const page = await document.querySelector<App>('ytmusic-app')?.networkManager?.fetch('/browse', { browseId: 'FEmusic_liked_playlists' });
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
  walk(page);
  return out;
}

// Kept in the page's own storage on this PC, which signing out clears.
const KEY = 'byco-recent';
const KEEP = 12;

export function recentSongs(): Tile[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(all) ? all as Tile[] : [];
  } catch { return []; }
}

/** Remembers songs as they play, and calls `changed` when the list changes. */
export function rememberSongs(changed: () => void, signal: AbortSignal): void {
  let last = '';
  onSong(({ now }) => {
    const s = song();
    if (!s || advert() || s.id === last) return;
    if (now && now.id !== s.id) return; // The queue is still catching up.
    last = s.id;
    const tile: Tile = { title: now?.title ?? s.title, detail: now?.artist ?? s.artist, art: now?.art ?? '', endpoint: { watchEndpoint: { videoId: s.id } } };
    const rest = recentSongs().filter((t) => (t.endpoint as { watchEndpoint?: { videoId?: string } }).watchEndpoint?.videoId !== s.id);
    localStorage.setItem(KEY, JSON.stringify([tile, ...rest].slice(0, KEEP)));
    changed();
  }, signal);
}

export interface Row { number: number; id: string; title: string; artist: string; album: string; length: string }

interface ListItem {
  playlistItemData?: { videoId?: string };
  flexColumns?: { musicResponsiveListItemFlexColumnRenderer?: { text?: Runs } }[];
  fixedColumns?: { musicResponsiveListItemFixedColumnRenderer?: { text?: Runs } }[];
}

/** Every song in a playlist. The page asks for them, a hundred or so at a time. */
export async function playlistSongs(browseId: string, progress: (count: number) => void): Promise<{ title: string; rows: Row[] }> {
  const ask = (body: object) => {
    const manager = document.querySelector<App>('ytmusic-app')?.networkManager;
    if (!manager) throw new Error('YouTube Music isn’t ready yet. Try again in a moment.');
    return manager.fetch('/browse', body);
  };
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
        number: rows.length + 1, id: item.playlistItemData?.videoId ?? '', title: column(0), artist: column(1), album: column(2),
        length: join(item.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text),
      });
    }
    progress(rows.length);
  };
  const first = await ask({ browseId });
  // Suggested songs come in a different kind of shelf, so they're left out.
  const shelf = find(first, 'musicPlaylistShelfRenderer') as { contents?: unknown[] } | undefined;
  read(shelf?.contents ?? []);
  const header = find(first, 'musicResponsiveHeaderRenderer') as { title?: Runs } | undefined;
  for (let page = 0; more && page < 100; page++) {
    const before = rows.length;
    const next = find(await ask({ continuation: more }), 'continuationItems') as unknown[] | undefined;
    read(next ?? []);
    if (rows.length === before) break;
  }
  return { title: join(header?.title), rows };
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
