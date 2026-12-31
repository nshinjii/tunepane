import { native, store } from './store';

const FIRST = 30_000;
const EVERY = 6 * 60 * 60_000;

/** Looks for new versions in the background. Finding none, or being offline, says nothing. */
export function watchForUpdates(notify: (text: string) => void): void {
  let told = '';
  const check = async () => {
    if (!store.get().autoUpdate) return;
    const ready = await native.updateCheck().catch(() => null);
    if (!ready || ready.version === told) return;
    told = ready.version;
    notify(`Tunepane ${ready.version} is ready. It installs when you quit.`);
  };
  setTimeout(() => { void check(); setInterval(() => void check(), EVERY); }, FIRST);
}
