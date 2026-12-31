// A playlist as text: tp1.<name>.<songs>.<check>. It carries the songs themselves, so it works for private playlists too.
export interface SharedList { title: string; ids: string[] }

const ID = 11; // Every YouTube video's ID is this long.
const MOST = 5000; // As many as a YouTube playlist holds.

const toText = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromText = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));

/** Catches a code that lost a piece on its way through a chat. */
function check(s: string): string {
  let n = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return n.toString(36).padStart(7, '0');
}

export function toCode({ title, ids }: SharedList): string {
  const body = `${toText([...title].slice(0, 100).join(''))}.${ids.slice(0, MOST).join('')}`;
  return `tp1.${body}.${check(body)}`;
}

/** Finds a code in whatever was pasted. Null if there isn't one; throws if it's damaged. */
export function fromCode(pasted: string): SharedList | null {
  const text = pasted.replace(/\s+/g, '');
  if (!text.includes('tp1.')) return null;
  const [, name, songs, sum] = /tp1\.([\w-]*)\.([\w-]+)\.([0-9a-z]{7})/.exec(text) ?? [];
  if (name === undefined || !songs || songs.length % ID || songs.length / ID > MOST || check(`${name}.${songs}`) !== sum) throw new Error('Part of that code is missing. Copy the whole code again.');
  return { title: fromText(name), ids: songs.match(new RegExp(`.{${ID}}`, 'g'))! };
}

/** Opens the playlist itself if anyone may see it. If not, its first 50 songs, which is all YouTube takes this way. */
export const phoneLink = (list: string | null, ids: string[]) => (list
  ? `https://music.youtube.com/playlist?list=${list}`
  : `https://www.youtube.com/watch_videos?video_ids=${ids.slice(0, 50).join(',')}`);
