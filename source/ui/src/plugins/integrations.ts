// Plugins that connect Tunepane to other apps. The connections themselves are in Rust.
import { fill, h } from '../dom';
import { onListen, report, type Listen } from '../listens';
import { onSong } from '../player';
import { native, type Address } from '../store';
import type { Plugin, PluginContext } from './types';

const common = { category: 'Integrations' as const, resources: 'Very low' as const };
const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const discord: Plugin = {
  ...common,
  id: 'discord',
  name: 'Discord Status',
  description: 'Shows the song on your Discord profile.',
  compatibility: 'Discord’s app on this PC',
  permissions: ['Tell the Discord app what you’re playing'],
  options: [{ key: 'app', label: 'Application ID', type: 'text', default: '', placeholder: 'Numbers only' }],
  start(ctx) {
    const id = ctx.option<string>('app').trim();
    if (!id) return ctx.status('Add an Application ID to start.');
    report(ctx.signal);
    ctx.status('Connecting…');
    native.discordSet(id).then(() => {
      if (ctx.signal.aborted) return;
      const check = () => void native.discordProblem().then((p) => { if (!ctx.signal.aborted) ctx.status(p || 'Connected.'); });
      setTimeout(check, 6000);
      const timer = setInterval(check, 15_000);
      ctx.signal.addEventListener('abort', () => clearInterval(timer));
    }, (e: unknown) => ctx.status(words(e)));
    return () => void native.discordSet('');
  },
  panel: () => h('p', { className: 'fine' }, 'Discord needs a free Application ID: create an app called Tunepane at discord.com/developers/applications and copy its Application ID here.'),
};

/** Sends songs to a scrobbling service, and tries again later if it can't be reached. */
function scrobbler(service: 'lastfm' | 'listenbrainz'): Plugin['start'] {
  return (ctx) => {
    const waiting: Listen[] = [];
    let busy = false;
    const flush = async () => {
      if (busy) return;
      busy = true;
      try {
        while (waiting[0]) {
          await native.listened(service, waiting[0], true);
          const sent = waiting.shift()!;
          if (!ctx.signal.aborted) ctx.status(`Saved ${sent.title}.`);
        }
      } catch (e) {
        if (!ctx.signal.aborted) ctx.status(`${words(e)}. ${waiting.length === 1 ? 'One song is' : `${waiting.length} songs are`} waiting.`);
      }
      busy = false;
    };
    void native.accounts().then((a) => { if (!a[service] && !ctx.signal.aborted) ctx.status('Not connected yet.'); });
    onListen({
      start: (l) => { void native.listened(service, l, false).catch(() => {}); void flush(); },
      done: (l) => { waiting.push(l); if (waiting.length > 100) waiting.shift(); void flush(); },
    }, ctx.signal);
  };
}

/** Shows whether a service is connected, and either how to connect or a disconnect button. */
function account(service: 'lastfm' | 'listenbrainz', connect: (done: (message: string) => void) => HTMLElement): () => HTMLElement {
  return () => {
    const box = h('div', { className: 'connect' });
    const message = h('p', { className: 'status', role: 'status' });
    const draw = () => void native.accounts().then((a) => fill(box,
      a[service]
        ? h('button', { className: 'plain', onclick: () => void native.accountForget(service).then(() => { message.textContent = 'Disconnected.'; draw(); }) }, 'Disconnect')
        : connect((m) => { message.textContent = m; draw(); }),
      message));
    draw();
    return box;
  };
}

const field = (label: string) => h('input', { type: 'password', 'aria-label': label, placeholder: label, autocomplete: 'off', spellcheck: false });

export const listenBrainz: Plugin = {
  ...common,
  id: 'listenbrainz',
  name: 'ListenBrainz',
  description: 'Keeps a history of what you listen to on listenbrainz.org.',
  compatibility: 'A free ListenBrainz account',
  permissions: ['Send songs you play to listenbrainz.org'],
  options: [],
  start: scrobbler('listenbrainz'),
  panel: account('listenbrainz', (done) => {
    const token = field('User token');
    const go = h('button', { className: 'plain' }, 'Connect');
    go.addEventListener('click', () => {
      go.disabled = true;
      native.listenbrainzConnect(token.value).then((name) => done(`Connected as ${name}.`), (e: unknown) => { go.disabled = false; done(words(e)); });
      token.value = '';
    });
    return h('div', {}, h('p', { className: 'fine' }, 'Copy your user token from listenbrainz.org/settings. Your computer’s password storage keeps it.'), token, go);
  }),
};

export const lastFm: Plugin = {
  ...common,
  id: 'lastfm',
  name: 'Last.fm',
  description: 'Scrobbles the songs you listen to.',
  compatibility: 'A Last.fm account and a free API key',
  permissions: ['Send songs you play to last.fm'],
  options: [],
  start: scrobbler('lastfm'),
  panel: account('lastfm', (done) => {
    const [key, secret] = [field('API key'), field('Shared secret')];
    const begin = h('button', { className: 'plain' }, 'Open Last.fm');
    const finish = h('button', { className: 'plain', hidden: true }, 'I’ve allowed it');
    const say = h('p', { className: 'status', role: 'status' });
    begin.addEventListener('click', () => {
      native.lastfmBegin(key.value, secret.value).then(
        () => { finish.hidden = false; say.textContent = 'Allow Tunepane in your browser, then come back here.'; },
        (e: unknown) => { say.textContent = words(e); });
    });
    finish.addEventListener('click', () => {
      native.lastfmFinish().then((name) => done(`Connected as ${name}.`), (e: unknown) => { say.textContent = words(e); });
    });
    return h('div', {}, h('p', { className: 'fine' }, 'Get a key and secret at last.fm/api/account/create (only a name is needed). You sign in on last.fm itself, never here.'),
      key, secret, begin, finish, say);
  }),
};

let address: Address | null = null;
let addressChanged = () => {};

export const localServer: Plugin = {
  ...common,
  id: 'local-server',
  name: 'Phone Remote, OBS and Stream Deck',
  description: 'Control Tunepane from your phone, show the song in OBS, and use it with Stream Deck or your own scripts.',
  compatibility: 'A web browser, OBS 28 or newer, Stream Deck',
  permissions: ['Run a small server on this PC', 'Be controlled by anyone who has the key'],
  options: [
    { key: 'network', label: 'Allow my phone (other devices on this network)', type: 'toggle', default: false },
    { key: 'port', label: 'Port', type: 'text', default: '26538' },
  ],
  start(ctx) {
    const port = Number(ctx.option<string>('port'));
    if (!Number.isInteger(port) || port < 1024 || port > 65535) return ctx.status('The port has to be a number from 1024 to 65535.');
    report(ctx.signal);
    native.serverStart(port, ctx.option<boolean>('network')).then((a) => {
      if (ctx.signal.aborted) return;
      address = a;
      ctx.status(a.network ? 'Running. Your firewall may ask to allow Tunepane on your network.' : 'Running on this PC only.');
      addressChanged();
    }, (e: unknown) => ctx.status(words(e)));
    return () => { address = null; void native.serverStop(false); addressChanged(); };
  },
  panel() {
    const box = h('div', { className: 'connect' });
    const copy = (label: string, path: string) => {
      const b = h('button', { className: 'plain' }, label);
      b.addEventListener('click', () => {
        void navigator.clipboard.writeText(`http://127.0.0.1:${address!.port}${path}${path.includes('?') ? '&' : '?'}key=${address!.key}`)
          .then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = label; }, 1500); });
      });
      return b;
    };
    addressChanged = () => {
      if (!address) return fill(box);
      const { network, port, key, code } = address;
      const link = `http://${network}:${port}/remote?key=${key}`;
      fill(box,
        network && h('div', { className: 'phone' }, qr(code), h('p', {}, 'Scan this with your phone’s camera. Your phone has to be on the same Wi-Fi. Only do this on a network you trust: the connection isn’t encrypted.')),
        network && h('p', { className: 'path' }, link),
        h('details', {}, h('summary', {}, 'OBS, Stream Deck and scripts'),
          h('p', {}, 'OBS: add a Browser source, 600 by 140, with the overlay address. Stream Deck: use the Website action with “Access in background” on.'),
          h('div', { className: 'actions' }, copy('Copy OBS overlay', '/overlay'), copy('Copy play/pause', '/api/toggle'), copy('Copy next', '/api/next'),
            copy('Copy previous', '/api/previous'), copy('Copy volume 50%', '/api/volume?to=50'), copy('Copy song details', '/api/now')),
          h('p', {}, 'Scripts can also connect to /ws, which sends every change and takes {"action":"next"}. Don’t share these addresses: the key in them controls Tunepane.')),
        h('button', { className: 'plain', onclick: () => void native.serverStop(true).then(() => restart()) }, 'Make a new key'));
    };
    const restart = () => native.serverStart(address!.port, !!address!.network).then((a) => { address = a; addressChanged(); });
    addressChanged();
    return box;
  },
};

/** Dark on white with a margin, whatever the theme: cameras need that. */
function qr(code: boolean[][]): HTMLCanvasElement {
  const [edge, dot] = [3, 5];
  const side = (code.length + edge * 2) * dot;
  const canvas = h('canvas', { width: side, height: side, role: 'img', 'aria-label': 'QR code for the phone remote' });
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, side, side);
  g.fillStyle = '#000';
  code.forEach((row, y) => row.forEach((dark, x) => { if (dark) g.fillRect((x + edge) * dot, (y + edge) * dot, dot, dot); }));
  return canvas;
}

export const notifications: Plugin = {
  ...common,
  id: 'notifications',
  name: 'Song Notifications',
  description: 'A quiet notification when a new song starts, unless you’re looking at Tunepane.',
  compatibility: 'Windows and Linux notifications',
  permissions: ['Show notifications'],
  options: [],
  start(ctx) {
    let last = '';
    onSong(({ now }) => {
      if (!now?.title || now.id === last) return;
      const first = !last;
      last = now.id;
      if (!first) native.notifySong(now.title, now.artist).catch((e: unknown) => ctx.status(words(e)));
    }, ctx.signal, true);
  },
};

const ACTIONS = [['toggle', 'Play or pause', 'Ctrl+Alt+Space'], ['next', 'Next song', 'Ctrl+Alt+Right'], ['previous', 'Previous song', 'Ctrl+Alt+Left'], ['show', 'Show Tunepane', 'Ctrl+Alt+B'], ['mini', 'Mini player', 'Ctrl+Alt+M']] as const;

export const shortcuts: Plugin = {
  ...common,
  id: 'shortcuts',
  name: 'Global Shortcuts',
  description: 'Control the music from any app. Your keyboard’s media keys work even without this.',
  compatibility: 'Windows, and Linux desktops that use X11',
  resources: 'None',
  permissions: ['Use key combinations in every app'],
  options: ACTIONS.map(([key, label, keys]) => ({ key, label, type: 'text', default: keys, placeholder: 'Off' })),
  start(ctx) {
    apply(ctx);
    return () => void native.shortcutsSet([]);
  },
  update: apply,
};

function apply(ctx: PluginContext): void {
  const wanted = ACTIONS.map(([action]) => ({ action, keys: ctx.option<string>(action).trim() }));
  void native.shortcutsSet(wanted).then((refused) => {
    if (!ctx.signal.aborted) ctx.status(refused.length ? `Can’t use ${refused.join(', ')}. Another app may have it, or it isn’t written like Ctrl+Alt+P.` : '');
  });
}

export const INTEGRATIONS: readonly Plugin[] = [localServer, discord, lastFm, listenBrainz, notifications, shortcuts];
