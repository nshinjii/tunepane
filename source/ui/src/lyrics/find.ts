import type { Song } from '../player';
import { parseLrc, type Line } from './lrc';

export type Lyrics =
  | { kind: 'synced'; lines: Line[]; from: string }
  | { kind: 'plain'; text: string; from: string }
  | { kind: 'instrumental'; from: string }
  | { kind: 'none' };

/** A synced file made for another version of the song would drift, so lengths must agree. */
const SAME_VERSION = 3;

const cache = new Map<string, Promise<Lyrics>>();

export function findLyrics(song: Song, useLrclib: boolean): Promise<Lyrics> {
  const key = `${song.id} ${useLrclib}`;
  let found = cache.get(key);
  if (!found) {
    found = search(song, useLrclib);
    cache.set(key, found);
    found.catch(() => cache.delete(key)); // Try again next time.
    if (cache.size > 20) cache.delete(cache.keys().next().value!);
  }
  return found;
}

async function search(song: Song, useLrclib: boolean): Promise<Lyrics> {
  let problem: unknown;
  const attempt = (p: Promise<Lyrics>) => p.catch((e: unknown): Lyrics => { problem = e; return { kind: 'none' }; });
  const first: Lyrics = useLrclib ? await attempt(lrclib(song)) : { kind: 'none' };
  if (first.kind !== 'none') return first;
  const second = await attempt(youtube(song));
  if (second.kind === 'none' && problem) throw problem;
  return second;
}

const plain = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** "Artist - Song (Official Video)" becomes "Song", which is what lyrics sites list. */
export function tidy(song: Song): { title: string; artist: string } {
  const artist = song.artist.replace(/ - Topic$|VEVO$/i, '').trim();
  let title = song.title.replace(/\s*[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|hd|4k|mv)\b[^)\]]*[)\]]/gi, '');
  const dash = title.indexOf(' - ');
  if (dash > 0 && plain(title.slice(0, dash)).includes(plain(artist).split(' ')[0] ?? '')) title = title.slice(dash + 3);
  return { title: title.trim() || song.title, artist };
}

interface Entry {
  trackName: string; artistName: string; duration: number; instrumental: boolean;
  plainLyrics: string | null; syncedLyrics: string | null;
}

/** lrclib.net, a free community library. It's sent the song's title and artist, nothing else. */
async function lrclib(song: Song): Promise<Lyrics> {
  const { title, artist } = tidy(song);
  const query = new URLSearchParams({ track_name: title, artist_name: artist });
  const r = await fetch(`https://lrclib.net/api/search?${query}`, {
    credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(12_000),
  });
  if (!r.ok) throw new Error(`The lyrics library answered with an error (${r.status}).`);
  const all = (await r.json()) as Entry[];
  const want = plain(title);
  const matches = all
    .filter((x) => plain(x.trackName).includes(want) || want.includes(plain(x.trackName)))
    .map((x) => ({ ...x, off: Math.abs(x.duration - song.duration) }))
    .sort((a, b) => a.off - b.off);
  const from = 'LRCLIB';
  const synced = matches.find((x) => x.syncedLyrics && x.off <= SAME_VERSION);
  if (synced) {
    const lines = parseLrc(synced.syncedLyrics!);
    if (lines.length) return { kind: 'synced', lines, from };
  }
  const words = matches.find((x) => x.plainLyrics);
  if (words) return { kind: 'plain', text: words.plainLyrics!, from };
  if (matches[0]?.instrumental) return { kind: 'instrumental', from };
  return { kind: 'none' };
}

// YouTube's answers are deep and untyped.
type Any = any;

/** YouTube Music's own lyrics. Never timed on the website. */
async function youtube(song: Song): Promise<Lyrics> {
  const ask = async (path: string, body: object): Promise<Any> => {
    const r = await fetch(`/youtubei/v1/${path}?prettyPrint=false`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ context: window.ytcfg?.get('INNERTUBE_CONTEXT'), ...body }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!r.ok) throw new Error(`YouTube Music answered with an error (${r.status}).`);
    return r.json();
  };
  const next = await ask('next', { videoId: song.id });
  const tabs: Any[] = next.contents?.singleColumnMusicWatchNextResultsRenderer?.tabbedRenderer
    ?.watchNextTabbedResultsRenderer?.tabs ?? [];
  const browseId = tabs.map((t) => t.tabRenderer?.endpoint?.browseEndpoint)
    .find((e) => e?.browseEndpointContextSupportedConfigs?.browseEndpointContextMusicConfig?.pageType === 'MUSIC_PAGE_TYPE_TRACK_LYRICS')?.browseId;
  if (!browseId) return { kind: 'none' };
  const page = await ask('browse', { browseId });
  const shelf = page.contents?.sectionListRenderer?.contents?.[0]?.musicDescriptionShelfRenderer;
  const text = (shelf?.description?.runs as Any[] | undefined)?.map((r) => r.text).join('');
  return text ? { kind: 'plain', text, from: 'YouTube Music' } : { kind: 'none' };
}
