// Brings playlists over from Spotify and others: reads an exported file, then finds each song on YouTube Music.
import { findSong, type Found } from './library';

export interface Wanted { title: string; artist: string }
export interface List { name: string; songs: Wanted[] }

/** Rows of a spreadsheet file, with quotes and commas inside cells. */
function rows(text: string): string[][] {
  const out: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      out.at(-1)!.push(cell.replace(/\r$/, ''));
      cell = '';
      if (c === '\n') out.push([]);
    } else cell += c;
  }
  out.at(-1)!.push(cell);
  return out.filter((r) => r.some((x) => x.trim()));
}

interface SpotifyData { playlists?: { name?: string; items?: { track?: { trackName?: string; artistName?: string } | null }[] }[] }

/** Understands Spotify's own "download your data" file, spreadsheets such as Exportify's, and plain "Artist - Song" lines. */
export function readLists(text: string, fileName: string): List[] {
  const name = fileName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim() || 'From Spotify';
  const clean = (lists: List[]) => lists.map((l) => ({ ...l, songs: l.songs.filter((s) => s.title) })).filter((l) => l.songs.length);
  const body = text.replace(/^\ufeff/, '');
  if (/^\s*\{/.test(body)) {
    const data = JSON.parse(body) as SpotifyData;
    return clean((data.playlists ?? []).map((p) => ({ name: p.name || name, songs: (p.items ?? []).map(({ track }) => ({ title: track?.trackName ?? '', artist: track?.artistName ?? '' })) })));
  }
  const [head = [], ...rest] = rows(body);
  const at = (what: RegExp) => head.findIndex((x) => what.test(x.trim()));
  const [title, artist, list] = [at(/^(track|song)( name| title)?$|^title$/i), at(/^artists?( name(\(s\)|s)?)?$/i), at(/^playlist( name)?$/i)];
  if (title >= 0 && artist >= 0) {
    const lists = new Map<string, Wanted[]>();
    for (const r of rest) {
      const key = (list >= 0 && r[list]?.trim()) || name;
      if (!lists.has(key)) lists.set(key, []);
      lists.get(key)!.push({ title: r[title]?.trim() ?? '', artist: r[artist]?.trim() ?? '' });
    }
    return clean([...lists].map(([n, songs]) => ({ name: n, songs })));
  }
  const lines = body.split(/\r?\n/).map((l) => /^\s*(?:\d+[.)]\s*)?(.+?)\s+[-–—]\s+(.+?)\s*$/.exec(l)).filter((m) => !!m);
  return clean([{ name, songs: lines.map((m) => ({ artist: m[1]!, title: m[2]! })) }]);
}

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[([].*?[)\]]/g, ' ').replace(/\s-\s.*(remaster|version|edit|mix|live|single|mono|stereo|from ).*$/i, '').replace(/\b(feat|ft)\b.*$/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Same name and one of the same artists. "Live" and "Remix" have to agree too. */
export function sameSong(want: Wanted, got: Found): boolean {
  const [a, b] = [plain(want.title), plain(got.title)];
  if (!a || !b || !(a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `))) return false;
  for (const kind of [/\blive\b/i, /\bremix\b/i, /\b(sped up|slowed)\b/i, /\bkaraoke\b/i]) if (kind.test(want.title) !== kind.test(got.title)) return false;
  const theirs = ` ${plain(got.artist)} `;
  return !want.artist || want.artist.split(/[,;&]| and /).some((x) => plain(x) && theirs.includes(` ${plain(x)} `));
}

export interface Match { want: Wanted; got: Found | null; sure: boolean }
/** Looks up every song, a few at once, keeping their order. */
export async function matchAll(songs: Wanted[], progress: (done: number) => void, signal: AbortSignal): Promise<Match[]> {
  const out: Match[] = new Array(songs.length);
  let [next, done, lost] = [0, 0, 0];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < songs.length && !signal.aborted) {
      const i = next++;
      const want = songs[i]!;
      let found: Found[] = [];
      for (let go = 0; go < 3; go++) {
        try { found = await findSong(`${want.title} ${want.artist}`); lost = 0; break; } catch {
          // A few in a row means YouTube or the connection has stopped answering, not that the songs are missing.
          if (++lost > 12) throw new Error('YouTube Music stopped answering. Try again in a few minutes.');
          await new Promise((r) => setTimeout(r, 1000 * 2 ** go));
        }
      }
      const good = found.find((f) => sameSong(want, f));
      out[i] = { want, got: good ?? found[0] ?? null, sure: !!good };
      progress(++done);
    }
  }));
  return out;
}
