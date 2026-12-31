// The one place that touches YouTube Music's player.
export type Command = 'toggle' | 'next' | 'previous' | 'shuffle' | 'repeat' | 'like';

export interface Track { title: string; artist: string; playing: boolean }

export function media(): HTMLVideoElement | null {
  return document.querySelector<HTMLVideoElement>('ytmusic-app video, video');
}

// YouTube Music is moving people to a new player bar, ytmusic-miniplayer, so both are handled.
const BAR = 'ytmusic-app-layout > [slot=player-bar]';

function click(old: string, now: string): void {
  document.querySelector<HTMLElement>(`${BAR} :is(${old}, .ytmusicPlayerControls${now}Button button)`)?.click();
}

/** Opens the page of the song that's playing. */
export function openPlayerPage(): void {
  if (document.querySelector('ytmusic-app-layout[player-page-open]')) return;
  document.querySelector<HTMLElement>(`${BAR} .toggle-player-page-button, ytmusic-miniplayer[slot=player-bar]`)?.click();
}

export function command(c: Command): void {
  if (c === 'next') click('.next-button', 'Next');
  else if (c === 'previous') click('.previous-button', 'Previous');
  else if (c === 'shuffle') click('.shuffle', 'Shuffle');
  else if (c === 'repeat') click('.repeat', 'Repeat');
  else if (c === 'like') likeButton()?.click();
  else {
    const v = media();
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
  }
}

/** Like comes before dislike in both bars. */
const likeButton = () => document.querySelector<HTMLElement>(`${BAR} :is(#button-shape-like, .ytSpecButtonViewModelHost) button`);

/** What YouTube Music's own buttons show. */
export function modes(): { shuffle: boolean; repeat: boolean; liked: boolean } {
  const bar = document.querySelector(BAR);
  const pressed = (e?: Element | null) => e?.getAttribute('aria-pressed') === 'true';
  const now = (name: string) => pressed(bar?.querySelector(`.ytmusicPlayerControls${name}Button button`));
  return {
    shuffle: now('Shuffle') || !!bar?.hasAttribute('shuffle-on'),
    repeat: now('Repeat') || ['ALL', 'ONE'].includes(bar?.getAttribute('repeat-mode') ?? ''),
    liked: pressed(likeButton()),
  };
}

export function track(): Track | null {
  const meta = navigator.mediaSession?.metadata;
  if (!meta?.title) return null;
  const v = media();
  return { title: meta.title, artist: meta.artist, playing: !!v && !v.paused };
}

/** Runs `f` when any of these media events fire anywhere on the page. */
export function onMedia(events: string[], f: (v: HTMLVideoElement) => void, signal: AbortSignal): void {
  const handler = (e: Event) => {
    if (e.target instanceof HTMLVideoElement) f(e.target);
  };
  for (const e of events) document.addEventListener(e, handler, { capture: true, signal });
}

export interface Song { id: string; title: string; artist: string; duration: number }

interface MoviePlayer extends HTMLElement {
  getVideoData?(): { video_id?: string; title?: string; author?: string };
  getDuration?(): number;
}

/** The song itself, even while an advert plays before it. */
export function song(): Song | null {
  const p = document.querySelector<MoviePlayer>('#movie_player');
  const d = p?.getVideoData?.();
  if (!d?.video_id || !d.title) return null;
  return { id: d.video_id, title: d.title, artist: d.author ?? '', duration: p?.getDuration?.() ?? 0 };
}

/** True from the moment a song is chosen. `song()` waits for its title, which takes a little longer. */
export const loaded = (): boolean => !!document.querySelector<MoviePlayer>('#movie_player')?.getVideoData?.()?.video_id;

export const advert = (): boolean => !!document.querySelector('#movie_player.ad-showing');

export interface QueueSong { id: string; title: string; artist: string; art: string }
interface QueueItem extends HTMLElement {
  data?: {
    videoId?: string;
    title?: { runs?: { text: string }[] };
    longBylineText?: { runs?: { text: string }[] };
    thumbnail?: { thumbnails?: { url: string }[] };
    navigationEndpoint?: { watchEndpoint?: { videoId?: string } };
  };
}

export interface Queue { now: QueueSong | null; next: QueueSong | null }

/** The song playing and the one after it, from YouTube Music's queue. */
export function queue(): Queue {
  // A song with a video is listed twice, one of them hidden.
  const items = [...document.querySelectorAll<QueueItem>('ytmusic-player-queue ytmusic-player-queue-item')].filter((e) => !e.closest('[hidden]'));
  const at = items.findIndex((e) => e.hasAttribute('selected'));
  const read = (e?: QueueItem): QueueSong | null => {
    const d = e?.data;
    if (!d) return null;
    return {
      id: d.videoId ?? d.navigationEndpoint?.watchEndpoint?.videoId ?? '',
      title: d.title?.runs?.map((r) => r.text).join('') ?? '',
      artist: d.longBylineText?.runs?.map((r) => r.text).join('').split(' • ')[0] ?? '',
      art: d.thumbnail?.thumbnails?.at(-1)?.url ?? '',
    };
  };
  return at < 0 ? { now: null, next: null } : { now: read(items[at]), next: read(items[at + 1]) };
}

/** Calls `f` when the song playing, or the one after it, changes. Rests while hidden unless told not to. */
export function onSong(f: (q: Queue) => void, signal: AbortSignal, evenHidden = false): void {
  let last = '';
  const check = () => {
    if (document.hidden && last && !evenHidden) return;
    const q = queue();
    const key = `${song()?.id} ${q.now?.id} ${q.next?.id} ${advert()}`;
    if (key === last) return;
    last = key;
    f(q);
  };
  onMedia(['playing', 'loadeddata'], check, signal);
  // The queue can change without the player: reordering it, for one.
  const timer = setInterval(check, 1500);
  signal.addEventListener('abort', () => clearInterval(timer));
  check();
}

export function seek(seconds: number): void {
  const p = document.querySelector<HTMLElement & { seekTo?(s: number, ahead: boolean): void }>('#movie_player');
  if (p?.seekTo) p.seekTo(seconds, true);
  else { const v = media(); if (v) v.currentTime = seconds; }
}

interface Volume extends HTMLElement { getVolume?(): number; setVolume?(n: number): void }

/** 0 to 100, as YouTube Music's own slider shows it. */
export function volume(): number {
  return document.querySelector<Volume>('#movie_player')?.getVolume?.() ?? Math.round((media()?.volume ?? 1) * 100);
}

export function setVolume(n: number): void {
  const p = document.querySelector<Volume>('#movie_player');
  if (p?.setVolume) p.setVolume(n);
  else { const v = media(); if (v) v.volume = n / 100; }
}
