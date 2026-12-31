import { fill, h } from '../dom';
import { song } from '../player';
import { listening, listeningStats, span } from '../plugins/library-tools';
import { plugins } from '../plugins/manager';
import { songStats, type Raw } from '../song-stats';
import type { Page } from './index';

const tile = (value: string, label: string) => h('div', { className: 'card tile' }, h('strong', {}, value), h('p', {}, label));

/** One bar a day for two weeks. Pointing at a bar says how long. */
function twoWeeks(days: [day: string, seconds: number][]): HTMLElement {
  const most = Math.max(...days.map(([, s]) => s), 1);
  const long = (d: string) => new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const said = h('p', { className: 'said', 'aria-hidden': 'true' });
  const say = (i: number) => { said.textContent = `${i === days.length - 1 ? 'Today' : long(days[i]![0])}: ${span(days[i]![1])}`; };
  say(days.length - 1);
  return h('div', {}, said, h('ol', { className: 'days', onpointerleave: () => say(days.length - 1) }, ...days.map(([d, s], i) => {
    const bar = h('span', { className: 'bar' });
    bar.style.height = `${(s / most) * 100}%`;
    return h('li', { 'aria-label': `${long(d)}: ${span(s)}`, onpointerenter: () => say(i) },
      h('span', { className: 'column' }, s > 0 && bar), h('small', { 'aria-hidden': 'true' }, new Date(`${d}T12:00`).toLocaleDateString(undefined, { weekday: 'narrow' })));
  })));
}

function top(title: string, items: { name: string; by?: string; seconds: number }[]): HTMLElement {
  const most = items[0]?.seconds || 1;
  return h('div', { className: 'card' }, h('h2', {}, title), h('ol', { className: 'ranks' }, ...items.map((x) => {
    const bar = h('span', { className: 'bar' });
    bar.style.width = `${(x.seconds / most) * 100}%`;
    return h('li', {}, h('span', { className: 'who' }, h('strong', {}, x.name), x.by && h('small', {}, x.by)), h('small', {}, span(x.seconds)), h('span', { className: 'track', 'aria-hidden': 'true' }, bar));
  })));
}

function yourListening(): HTMLElement[] {
  const on = plugins.state(listeningStats).enabled;
  const all = on ? listening() : null;
  if (!on) {
    return [h('div', { className: 'card' }, h('h2', {}, 'Your listening'),
      h('p', {}, 'See how long you listen, and your most played songs and artists. It’s counted from when you switch it on, and kept only on this PC.'),
      h('div', { className: 'actions' }, h('button', { className: 'primary', onclick: () => plugins.setEnabled(listeningStats, true) }, 'Start counting')))];
  }
  if (!all) return [h('div', { className: 'card' }, h('p', {}, 'Loading your listening…'))];
  return [
    h('div', { className: 'tiles' }, tile(span(all.today), 'Today'), tile(span(all.week), 'Last 7 days'), tile(span(all.total), 'All time'), tile(all.count.toLocaleString(), 'Different songs')),
    h('div', { className: 'card' }, h('h2', {}, 'Last two weeks'), twoWeeks(all.days)),
    all.songs.length > 0 ? h('div', { className: 'pair' }, top('Top songs', all.songs), top('Top artists', all.artists))
      : h('div', { className: 'card' }, h('p', {}, 'Play some music and your top songs show up here.')),
  ];
}

function thisSong(): HTMLElement {
  const s = song();
  const box = h('div', { className: 'card' }, h('h2', {}, 'This song'));
  if (!s) { box.append(h('p', {}, 'Play a song to see how it’s being played.')); return box; }
  const player = document.querySelector<HTMLElement & { getStatsForNerds?(): Raw }>('#movie_player');
  let facts: [string, string][] = [];
  try { facts = songStats(player?.getStatsForNerds?.() ?? {}); } catch { /* YouTube changed it. The rest still works. */ }
  box.append(h('dl', {}, ...([['Song', s.title], ['Artist', s.artist], ...facts, ['YouTube ID', s.id]] as const).flatMap(([k, v]) => (v ? [h('dt', {}, k), h('dd', {}, v)] : []))));
  return box;
}

export const stats: Page = (signal) => {
  const mine = h('div', {});
  const now = h('div', {});
  let was = '';
  const draw = () => {
    const song = thisSong();
    if (song.textContent !== now.textContent) fill(now, song);
    // Redrawn only when it changes, so a bar being pointed at isn't pulled away.
    const is = JSON.stringify([plugins.state(listeningStats).enabled, listening()]);
    if (is === was) return;
    was = is;
    fill(mine, ...yourListening());
  };
  draw();
  mine.addEventListener('click', () => setTimeout(draw));
  const timer = setInterval(() => { if (!document.hidden) draw(); }, 1000);
  signal.addEventListener('abort', () => clearInterval(timer));
  return h('div', { className: 'stats' }, h('h1', {}, 'Stats'), mine, now);
};
