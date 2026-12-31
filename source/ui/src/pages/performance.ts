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

  const refresh = async () => {
    try {
      const s = await native.perf();
      memory.value.textContent = `${Math.round(s.memoryBytes / 1024 / 1024)} MB`;
      cpu.value.textContent = `${s.cpuPercent.toFixed(1)}%`;
      processes.value.textContent = String(s.processes);
      note.textContent = '';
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
      row('Low RAM Mode', 'Turns off blur, glow and animations, and asks the browser engine to keep its memory low all the time.',
        toggle('Low RAM Mode', store.get().lowRam, (lowRam) => store.update({ lowRam })))),
    h('div', { className: 'card' },
      row('Plugins running', on.length ? on.map((p) => `${p.name} (${p.resources.toLowerCase()})`).join(', ') : 'None')));
};
