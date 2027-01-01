import { h, row, toggle } from '../dom';
import { track } from '../player';
import { plugins } from '../plugins/manager';
import { native, store } from '../store';
import type { Page } from './index';

export const performance: Page = (signal) => {
  const tile = (label: string) => {
    const value = h('strong', {}, '…');
    return { value, box: h('div', { className: 'card tile' }, value, h('p', {}, label)) };
  };
  const memory = tile('Memory');
  const cpu = tile('CPU');
  const processes = tile('Processes');
  const playing = tile('Now playing');
  const note = h('p', { className: 'status', role: 'status' });

  // The browser engine only takes its smaller setting as it starts.
  const again = h('div', { className: 'card', hidden: true });
  let lean: boolean | null = null;
  const offer = () => {
    const low = store.get().lowRam;
    again.hidden = lean === null || lean === low;
    again.replaceChildren(row(low ? 'Restart to finish turning it on' : 'Restart to finish turning it off',
      low ? 'Effects are off already. The browser engine’s smaller setting starts when Tunepane does. The song stops, and your playlists stay as they are.' : 'The smaller memory setting stays until Tunepane starts again. The song stops, and your playlists stay as they are.',
      h('button', { className: 'primary', onclick: () => void store.saved().then(() => native.restart()).catch((e) => { note.textContent = `Couldn’t restart: ${String(e)}`; }) }, 'Restart now')));
  };

  const refresh = async () => {
    try {
      const s = await native.perf();
      memory.value.textContent = `${Math.round(s.memoryBytes / 1024 / 1024)} MB`;
      cpu.value.textContent = `${s.cpuPercent.toFixed(1)}%`;
      processes.value.textContent = String(s.processes);
      note.textContent = '';
      if (lean !== s.lean) { lean = s.lean; offer(); }
    } catch (e) {
      note.textContent = `Couldn’t read usage: ${String(e)}`;
    }
    const t = track();
    playing.value.textContent = t ? t.title : 'Nothing';
  };
  void refresh();
  // Measuring costs CPU too, so it only happens while this page is open and visible.
  const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 2000);
  signal.addEventListener('abort', () => clearInterval(timer));

  const on = plugins.all().filter((p) => plugins.state(p).enabled);
  return h('div', {},
    h('h1', {}, 'Performance'),
    h('div', { className: 'tiles' }, memory.box, cpu.box, processes.box, playing.box),
    note,
    h('p', { className: 'lead' }, 'Memory adds up every Tunepane process, so parts they share are counted more than once. Expect it to read higher than Task Manager.'),
    h('div', { className: 'card' },
      row('Low RAM Mode', 'For computers with little memory. Runs the browser engine in its smaller setting, and turns off blur, glow and animations.',
        toggle('Low RAM Mode', store.get().lowRam, (lowRam) => { store.update({ lowRam }); offer(); }))),
    again,
    h('div', { className: 'card' },
      row('Plugins running', on.length ? on.map((p) => `${p.name} (${p.resources.toLowerCase()})`).join(', ') : 'None')));
};
