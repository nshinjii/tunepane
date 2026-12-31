// Plays any list of songs through YouTube Music's own queue. Works without an account.
import { openTile, post } from './library';
import { onSong } from './player';
import { shell } from './shell-link';

interface Panel { videoId?: string; title?: { runs?: unknown[] } }
interface Item { playlistPanelVideoRenderer?: Panel; playlistPanelVideoWrapperRenderer?: { primaryRenderer?: Item } }
interface Queue { items: Item[]; nextQueueItemId: number; selectedItemIndex: number }
interface QueueElement extends HTMLElement { queue?: { store?: { store?: { getState(): { queue: Queue }; dispatch(action: object): void } } } }

const AT_ONCE = 100;
const store = () => document.querySelector<QueueElement>('ytmusic-player-queue')?.queue?.store?.store;
const panel = (i?: Item): Panel | undefined => i?.playlistPanelVideoRenderer ?? i?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer;
const idOf = (i?: Item): string => panel(i)?.videoId ?? '';
/** A song that was taken down comes back without a name, and would sit in the queue as a gap. */
const playable = (i?: Item): i is Item => !!idOf(i) && !!panel(i)?.title?.runs?.length;

let current = new AbortController();

/** Starts with the first and lines the rest up behind it, a hundred at a time so long lists stay light. */
export async function playSongs(ids: string[]): Promise<void> {
  current.abort();
  const mine = current = new AbortController();
  const [first, ...rest] = ids;
  if (!first) return;
  const before = store()?.getState().queue.items;
  shell.close();
  openTile({ title: '', detail: '', art: '', endpoint: { watchEndpoint: { videoId: first } } });
  for (let i = 0; i < 100; i++) {
    const items = store()?.getState().queue.items;
    if (items?.length && items !== before && idOf(items[0]) === first) break;
    if (i === 99) return shell.notify('YouTube Music didn’t start the playlist. Try again in a moment.');
    await new Promise((r) => setTimeout(r, 100));
    if (mine.signal.aborted) return;
  }

  let tail = first;
  let busy = false;
  const more = async () => {
    const queue = store()?.getState().queue;
    if (!queue || busy || !rest.length) return;
    // Something else was started since, so leave its queue alone.
    if (!queue.items.some((x) => idOf(x) === tail)) return mine.abort();
    if (queue.items.length - queue.selectedItemIndex > 30) return;
    busy = true;
    try {
      const some = rest.slice(0, AT_ONCE);
      const got = await post('/music/get_queue', { videoIds: some }) as { queueDatas?: { content?: Item }[] };
      const now = store();
      const state = now?.getState().queue;
      if (mine.signal.aborted || !now || !state?.items.some((x) => idOf(x) === tail)) return mine.abort();
      const items = (got.queueDatas ?? []).map((x) => x.content).filter(playable);
      rest.splice(0, AT_ONCE);
      if (!items.length) return;
      now.dispatch({ type: 'ADD_ITEMS', payload: { nextQueueItemId: state.nextQueueItemId, index: state.items.length, items, shuffleEnabled: false, shouldAssignIds: true } });
      tail = idOf(items.at(-1));
    } catch { /* The next song asks again. */ } finally { busy = false; }
  };
  await more();
  onSong(() => void more(), mine.signal, true);
}

export function shuffled<T>(all: readonly T[]): T[] {
  const out = [...all];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
