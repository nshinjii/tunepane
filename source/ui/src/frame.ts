// The window has no title bar. This draws its buttons and lets the top of the app move it.
import { h, icon } from './dom';
import { glassHost } from './glass';
import { native } from './store';

const FULL = 'M6 6h12v12H6V6Zm1.400 1.400v9.200h9.200V7.400H7.400Z';
const RESTORE = 'M9 5h10v10h-3v4H5V9h4V5Zm1.400 4H16v4.600h1.600V6.400h-7.200V9Zm-4 1.400v7.200h8.200v-7.200H6.400Z';
/** Where pressing does something else. */
const BUSY = 'a, button, input, select, textarea, [role=button], [role=menu], #byco-wordmark, ytmusic-search-box, ytmusic-nav-bar .right-content > *';
const BARS = 'ytmusic-nav-bar, nav, .stage > header';

export function mountFrame(): void {
  const { host, shadow } = glassHost('byco-window');
  const button = (label: string, path: string, act: () => unknown) => h('button', { title: label, 'aria-label': label, onclick: act }, icon(path));
  const size = button('Maximize', FULL, () => native.windowAct('maximize'));
  shadow.append(h('div', { className: 'window-buttons', role: 'group', 'aria-label': 'Window' },
    button('Minimize', 'M6 11.300h12v1.400H6v-1.400Z', () => native.windowAct('minimize')), size,
    button('Close', 'm7 6 5 5 5-5 1 1-5 5 5 5-1 1-5-5-5 5-1-1 5-5-5-5 1-1Z', () => native.windowAct('close'))));
  document.body.append(host);

  const label = (full: boolean) => {
    size.title = full ? 'Restore' : 'Maximize';
    size.setAttribute('aria-label', size.title);
    size.replaceChildren(icon(full ? RESTORE : FULL));
  };
  // Only the system knows: a window can fill a small screen without being maximized.
  let wait = 0;
  window.addEventListener('resize', () => {
    clearTimeout(wait);
    wait = window.setTimeout(() => void native.windowAct('look').then(label), 150);
  });

  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || document.fullscreenElement || document.getElementById('byco-mini')) return;
    const path = e.composedPath().filter((x): x is Element => x instanceof Element);
    if (path.some((x) => x.matches(BUSY)) || !(e.clientY < 10 || path.some((x) => x.matches(BARS)))) return;
    // Windows takes over the pointer once a move starts, so a double-click never arrives as one.
    void native.windowAct(e.detail === 2 ? 'maximize' : 'drag');
  });
  void native.windowAct('drawn').then(label);
}
