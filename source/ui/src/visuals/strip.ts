import { glassHost } from '../glass';
import { plugins } from '../plugins/manager';
import { store } from '../store';
import { VISUALS } from './options';
import { visualizer } from './view';

/** The visualizer that stands on top of the player bar, when it's switched on. */
export function mountStrip(): void {
  let running: AbortController | null = null;
  const sync = () => {
    const on = plugins.value(VISUALS, 'strip') === true && !store.get().lowRam;
    if (on === !!running) return;
    running?.abort();
    running = null;
    if (!on) return;
    running = new AbortController();
    const { host, shadow } = glassHost('byco-strip');
    shadow.append(visualizer(running.signal));
    document.body.append(host);
    running.signal.addEventListener('abort', () => host.remove());
  };
  store.subscribe(sync);
  sync();
}
