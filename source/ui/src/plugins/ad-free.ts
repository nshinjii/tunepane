import { signedIn } from '../account';
import { advert, media, onMedia } from '../player';
import type { Plugin } from './types';

// Where YouTube's player data says which adverts to play.
const ADVERTS = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams'];

/** Takes the adverts out of player data. Leaves everything else as it was. */
export function withoutAdverts<T>(data: T): T {
  if (!data || typeof data !== 'object') return data;
  const d = data as Record<string, unknown>;
  for (const key of ADVERTS) if (key in d) delete d[key];
  if (d['playerResponse']) withoutAdverts(d['playerResponse']);
  return data;
}

/** For guests only: does nothing at all while someone is signed in. */
export const adFree: Plugin = {
  id: 'ad-free',
  name: 'Ad-free for Guests',
  category: 'Playback',
  description: 'Plays songs without adverts while you’re not signed in. YouTube’s terms don’t allow blocking adverts, so it’s your choice to switch this on, and YouTube may stop it working at any time.',
  compatibility: 'Only while you’re not signed in',
  resources: 'Very low',
  permissions: ['Read and change YouTube’s player data', 'Control playback'],
  options: [],
  start(ctx) {
    if (signedIn()) return ctx.status('Resting while you’re signed in');
    ctx.status('On');

    const { parse } = JSON;
    const { json } = Response.prototype;
    const ourParse: typeof JSON.parse = (text, reviver) => withoutAdverts(parse(text, reviver));
    const ourJson = async function (this: Response) { return withoutAdverts(await json.call(this)); };
    JSON.parse = ourParse;
    Response.prototype.json = ourJson;

    // One that was already on its way: silence it and go to its end.
    let muted = false;
    let repeats = false;
    const back = (v: HTMLVideoElement) => {
      if (muted) v.muted = false;
      if (repeats) v.loop = true;
      muted = repeats = false;
    };
    const skip = () => {
      const v = media();
      if (!v) return;
      if (advert()) {
        if (!v.muted) { v.muted = true; muted = true; }
        // On repeat, reaching the end would only start it again.
        if (v.loop) { v.loop = false; repeats = true; }
        if (Number.isFinite(v.duration) && v.duration > 0) v.currentTime = v.duration;
        document.querySelector<HTMLElement>('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button')?.click();
      } else back(v);
    };
    onMedia(['playing', 'durationchange', 'loadedmetadata'], () => setTimeout(skip, 50), ctx.signal);
    skip();

    return () => {
      // Something else may have wrapped these since. Taking ours out from under it would break it.
      if (JSON.parse === ourParse) JSON.parse = parse;
      if (Response.prototype.json === ourJson) Response.prototype.json = json;
      const v = media();
      if (v) back(v);
    };
  },
};
