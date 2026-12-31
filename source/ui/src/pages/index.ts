import { account } from './account';
import { lyrics } from './lyrics';
import { marketplace } from './marketplace';
import { performance } from './performance';
import { plugins } from './plugins';
import { mine, playlist } from './playlist';
import { settings } from './settings';
import { share } from './share';
import { stats } from './stats';
import { themes } from './themes';
import { visualizers } from './visualizers';

/** Draws a page. `signal` is aborted when the page closes. */
export type Page = (signal: AbortSignal) => HTMLElement;

export type Section =
  | 'plugins' | 'themes' | 'marketplace' | 'lyrics' | 'visualizers' | 'performance' | 'account' | 'settings' | 'share' | 'stats' | 'playlist' | 'mine';

export const PAGES: Record<Section, Page> = {
  plugins,
  themes,
  marketplace,
  lyrics,
  visualizers,
  performance,
  account,
  settings,
  share,
  stats,
  playlist,
  mine,
};
