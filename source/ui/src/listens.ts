// Works out what's playing for other apps, and when a song counts as listened to.
import { artwork } from './art';
import { advert, media, onMedia, onSong, queue, song, volume } from './player';
import { native, type Now } from './store';

export interface Listen { id: string; title: string; artist: string; album: string; duration: number; /** Unix seconds. */ started: number }

export function now(): Now {
  const s = song();
  const v = media();
  const q = queue().now;
  const same = !!q && q.id === s?.id;
  return {
    id: s?.id ?? '', title: (same && q.title) || s?.title || '', artist: (same && q.artist) || s?.artist || '',
    album: navigator.mediaSession?.metadata?.album ?? '', art: artwork(300) || (same ? q.art : ''),
    duration: s?.duration ?? 0, position: v?.currentTime ?? 0, playing: !!v && !v.paused && !advert(), volume: volume(), at: Date.now(),
  };
}

let followers = 0;
let running: AbortController | null = null;

/** Keeps Tunepane's Rust side told about the music while anything needs it. */
export function report(signal: AbortSignal): void {
  if (!followers++) {
    running = new AbortController();
    let timer = 0;
    const tell = () => {
      clearTimeout(timer);
      // Several events come at once. The title and artwork settle a moment after the first.
      timer = window.setTimeout(() => void native.nowPlaying(now()).catch(() => {}), 250);
    };
    onSong(() => { tell(); setTimeout(tell, 1500); }, running.signal, true);
    onMedia(['play', 'playing', 'pause', 'seeked', 'volumechange', 'durationchange'], tell, running.signal);
    running.signal.addEventListener('abort', () => clearTimeout(timer));
  }
  signal.addEventListener('abort', () => { if (!--followers) running?.abort(); });
}

/**
 * Follows the usual rule for scrobbling: songs over 30 seconds count once half is played,
 * or four minutes. Skipping ahead isn't listening, so only time really played counts.
 */
export function onListen(on: { start?(l: Listen): void; done?(l: Listen): void; time?(l: Listen, seconds: number): void }, signal: AbortSignal): void {
  let current: Listen | null = null;
  let heard = 0;
  let counted = false;
  let at = 0;
  onMedia(['timeupdate'], (v) => {
    if (v !== media() || advert()) return;
    const s = song();
    if (!s) return;
    const step = v.currentTime - at;
    at = v.currentTime;
    // Played again from the top, as with repeat.
    const again = counted && v.currentTime < 5 && step < -10;
    if (current?.id !== s.id || again) {
      const n = now();
      current = { id: s.id, title: n.title, artist: n.artist, album: n.album, duration: s.duration, started: Math.round(Date.now() / 1000 - v.currentTime) };
      [heard, counted] = [0, false];
      on.start?.(current);
      return;
    }
    if (step <= 0 || step > 3) return;
    heard += step;
    on.time?.(current, step);
    const length = s.duration || v.duration;
    if (counted || !(length > 30) || heard < Math.min(length / 2, 240)) return;
    counted = true;
    // Names are complete by now, even if they weren't when it started.
    const n = now();
    if (n.id === current.id) Object.assign(current, { title: n.title, artist: n.artist, album: n.album });
    on.done?.({ ...current, duration: length });
  }, signal);
}
