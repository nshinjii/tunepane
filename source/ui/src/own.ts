// Your own playlists, kept in a file on this PC. No account is involved.
import { clearRecent, libraryChanged, recentSongs, songIn, type Tile } from './library';
import { native } from './store';

export interface OwnSong { id: string; title: string; artist: string; art: string }
export interface OwnList { id: string; title: string; songs: OwnSong[]; /** The YouTube playlist it was saved from. */ from?: string }

export const RECENT = 'recent';
export const LIKED = 'liked';
let lists: OwnList[] | null = null;
let problem = 'Your playlists are still loading. Try again in a moment.';

export async function loadOwn(): Promise<void> {
  try { lists = (await native.playlistsGet())?.lists ?? []; } catch (e) { problem = String(e); }
  libraryChanged(true);
}
export const ownProblem = (): string => (lists ? '' : problem);

/** The songs played last behave like any other playlist, but come from what's been playing. */
const recent = (): OwnList => ({ id: RECENT, title: 'Recent Plays', songs: recentSongs().map((t) => ({ id: songIn(t), title: t.title, artist: t.detail, art: t.art })).filter((s) => s.id) });
export function ownLists(): OwnList[] {
  const played = recent();
  return [...(played.songs.length ? [played] : []), ...(lists ?? [])];
}
export const ownList = (id: string): OwnList | undefined => (id === RECENT ? recent() : lists?.find((l) => l.id === id));
export const ownTiles = (): Tile[] => ownLists().map((l) => ({
  title: l.title, detail: `${l.songs.length.toLocaleString()} ${l.songs.length === 1 ? 'song' : 'songs'}`, art: l.songs.find((s) => s.art)?.art ?? '', endpoint: { own: l.id },
}));

let saving: Promise<void> = Promise.resolve();
/** Changes wait their turn, and count only once they're on disk. */
function change(f: (all: OwnList[]) => OwnList[]): Promise<void> {
  const next = saving.then(async () => {
    // Never written before it's been read, or a bad start would wipe everything.
    if (!lists) throw new Error(problem);
    const all = f(lists);
    await native.playlistsSet({ lists: all });
    lists = all;
    libraryChanged(true);
  });
  saving = next.catch(() => {});
  return next;
}
const edit = (id: string, f: (l: OwnList) => OwnList) => change((all) => all.map((l) => (l.id === id ? f(l) : l)));

export async function addList(title: string, songs: OwnSong[], from?: string): Promise<string> {
  const id = crypto.randomUUID();
  await change((all) => [{ id, title, songs, ...(from ? { from } : {}) }, ...all]);
  return id;
}
export const addTo = (id: string, songs: OwnSong[]): Promise<void> => edit(id, (l) => ({ ...l, songs: [...l.songs, ...songs] }));
export const rename = (id: string, title: string): Promise<void> => edit(id, (l) => ({ ...l, title }));
/** `at` is its place in the list, since a song can be in there twice. */
export const takeOut = (id: string, at: number, song: string): Promise<void> => edit(id, (l) => (l.songs[at]?.id === song ? { ...l, songs: l.songs.filter((_, i) => i !== at) } : l));
export const removeList = (id: string): Promise<void> => (id === RECENT ? Promise.resolve(clearRecent()) : change((all) => all.filter((l) => l.id !== id)));

export const isLiked = (song: string): boolean => !!ownList(LIKED)?.songs.some((s) => s.id === song);
/** Liking without an account keeps the song in a playlist called Liked songs. */
export async function like(song: OwnSong): Promise<boolean> {
  const was = isLiked(song.id);
  await change((all) => {
    const have = all.find((l) => l.id === LIKED) ?? { id: LIKED, title: 'Liked songs', songs: [] };
    const rest = have.songs.filter((s) => s.id !== song.id);
    return [{ ...have, songs: was ? rest : [song, ...rest] }, ...all.filter((l) => l.id !== LIKED)];
  });
  return !was;
}
