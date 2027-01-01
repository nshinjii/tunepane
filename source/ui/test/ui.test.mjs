// Runs the built interface on the live music.youtube.com page, with a stand-in for the
// Rust side. Pass part of a test's name to run only that one. Needs Playwright and internet access. Set SHOTS=<folder> for screenshots.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const ui = readFileSync(new URL('../dist/byco.js', import.meta.url), 'utf8');
const shots = process.env.SHOTS;

const fakeRust = (saved) => {
  if (location.origin !== 'https://music.youtube.com') return;
  const key = 'fake-rust';
  window.__calls = [];
  window.__TAURI_INTERNALS__ = {
    transformCallback: () => 0,
    async invoke(cmd, args) {
      window.__calls.push(cmd);
      (window.__sent ??= []).push([cmd, args]);
      if (cmd === 'addon_check' || cmd === 'addon_install') {
        const a = { author: '', description: '', permissions: [], options: [], css: '', code: '', ...JSON.parse(args.text) };
        if (!a.tunepanePlugin) throw 'That isn’t a Tunepane plugin file';
        if (cmd === 'addon_check') return a;
        const all = JSON.parse(localStorage.getItem('addons') ?? '[]').filter((x) => x.addon.id !== a.id);
        return void localStorage.setItem('addons', JSON.stringify([...all, { addon: a, source: args.source }]));
      }
      if (cmd === 'addon_list') return JSON.parse(localStorage.getItem('addons') ?? '[]').map((x) => ({ ...x, addon: { ...x.addon, code: x.addon.code && 'yes' } }));
      if (cmd === 'addon_remove') return void localStorage.setItem('addons', JSON.stringify(JSON.parse(localStorage.getItem('addons')).filter((x) => x.addon.id !== args.id)));
      if (cmd === 'market_fetch') { const f = window.__web?.[args.url]; if (!f) throw 'That address answered with error 404'; return JSON.stringify(f); }
      if (cmd === 'server_start') return { port: args.port, key: 'k'.repeat(32), network: args.network ? '192.168.1.20' : null, code: Array.from({ length: 33 }, (_, y) => Array.from({ length: 33 }, (_, x) => (x * y) % 3 === 0)) };
      if (cmd === 'playlists_get') { if (window.__damaged) throw 'Couldn’t read your playlists'; return JSON.parse(localStorage.getItem('own') ?? 'null'); }
      if (cmd === 'playlists_set') return void localStorage.setItem('own', JSON.stringify(args.playlists));
      if (cmd === 'accounts') return { listenbrainz: !!window.__token, lastfm: false };
      if (cmd === 'listenbrainz_connect') { if (args.token !== 'good') throw 'ListenBrainz doesn’t recognise that token'; window.__token = true; return 'sam'; }
      if (cmd === 'discord_problem') return '';
      if (cmd === 'shortcuts_set') return args.shortcuts.filter((x) => x.keys === 'Ctrl+Alt+B').map((x) => x.keys);
      if (cmd === 'file_export') { window.__exported = args.contents; return 'C:\\Downloads\\x.csv'; }
      if (cmd === 'history_get') return JSON.parse(localStorage.getItem('history') ?? 'null');
      if (cmd === 'history_set') return void localStorage.setItem('history', JSON.stringify(args.history));
      if (cmd === 'settings_get') return JSON.parse(localStorage.getItem(key) ?? JSON.stringify(saved));
      if (cmd === 'settings_set') return void localStorage.setItem(key, JSON.stringify(args.settings));
      if (cmd === 'perf_stats') return { memoryBytes: 412 * 1024 * 1024, cpuPercent: 1.25, processes: 7, lean: !!window.__lean };
      if (cmd === 'wallpaper_save') { localStorage.setItem('wallpaper', args.data); return '0123456789abcdef'; }
      if (cmd === 'wallpaper_load') return localStorage.getItem('wallpaper');
      if (cmd === 'video_save') { if (!(args instanceof Uint8Array)) throw 'not bytes'; window.__video = args; return 'fedcba9876543210'; }
      if (cmd === 'video_load') return window.__video.slice().buffer;
      if (cmd === 'theme_export') { window.__exported = args.contents; return 'C:\\Downloads\\x.tunepane-theme'; }
      if (cmd === 'update_check') return window.__update ?? null;
      if (cmd === 'app_info') return { version: '1.0.0', settingsFile: 'C:\\Users\\you\\settings.json' };
    },
  };
};
/** Listens to what reaches the speakers. */
const spy = () => {
  if (location.origin !== 'https://music.youtube.com') return;
  // YouTube Music's player drops a sound it didn't load itself as soon as it's asked to jump.
  window.addEventListener('seeking', (e) => e.stopImmediatePropagation(), true);
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      const split = new ChannelSplitterNode(this.context, { numberOfOutputs: 2 });
      window.__out = [0, 1].map((i) => {
        const a = new AnalyserNode(this.context, { fftSize: 8192 });
        connect.call(split, a, i);
        return a;
      });
      // Mixed to stereo as speakers do, so mono sound counts in both ears.
      const stereo = new GainNode(this.context, { channelCount: 2, channelCountMode: 'explicit' });
      connect.call(this, stereo);
      connect.call(stereo, split);
    }
    return connect.call(this, to, ...rest);
  };
};
/** For a failure message: is the sound itself still playing? */
const soundState = (page) => page.evaluate(() => JSON.stringify([...document.querySelectorAll('video')].map((v) => ({ mine: !!v.dataset.test, paused: v.paused, volume: v.volume, muted: v.muted, at: v.currentTime, src: v.currentSrc.slice(0, 30), ready: v.readyState })).concat({ context: window.__out?.[0].context.state })));
/** Loudness of each channel in dB. */
const heard = (page) => page.evaluate(() => window.__out?.map((a) => {
  const b = new Float32Array(a.fftSize);
  a.getFloatTimeDomainData(b);
  return Math.round(20 * Math.log10(Math.sqrt(b.reduce((n, x) => n + x * x, 0) / b.length) + 1e-9) * 10) / 10;
}));
const DEFAULTS = { theme: 'byco', themes: [], closeToTray: true, lowRam: false, rememberMe: true, lastSignIn: null, plugins: {}, look: 2 };

// As WebView2 introduces itself. YouTube Music refuses a "headless" browser.
const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
/** YouTube Music gives some people a new player bar. This picks which one a test gets. */
const pickBar = (isNew) => {
  let y;
  Object.defineProperty(window, 'ytcfg', { configurable: true, get: () => y, set(v) {
    y = v;
    const set = v.set;
    if (!set || set.patched) return;
    v.set = function (...a) {
      for (const c of a) if (c?.EXPERIMENT_FLAGS) c.EXPERIMENT_FLAGS.music_web_enable_wiz_miniplayer = isNew;
      return set.apply(this, a);
    };
    v.set.patched = true;
  } });
};
async function open(saved = {}, viewport = { width: 1200, height: 780 }, newBar = false) {
  const page = await (await browser.newContext({ viewport, userAgent, locale: 'en-GB' })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(fakeRust, { ...DEFAULTS, ...saved });
  await page.addInitScript(pickBar, newBar);
  await page.addInitScript(spy);
  await page.addInitScript(ui);
  await page.goto('https://music.youtube.com/', { waitUntil: 'domcontentloaded' });
  await page.locator('#byco nav').waitFor({ timeout: 30000 });
  await page.locator('ytmusic-two-row-item-renderer').first().waitFor();
  return page;
}
const saved = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('fake-rust')));
const section = async (page, id) => {
  if (!['home', 'explore', 'library', 'lyrics'].includes(id)) await page.locator('#byco nav .tools').click();
  await page.locator(`#byco [data-id=${id}]`).click();
};
const shot = (page, name) => shots && page.screenshot({ path: `${shots}/${name}.png` });
/** Puts a silent looping sound in YouTube Music's own player element. */
const playSilence = (page) => page.evaluate(async () => {
  const n = 80000, b = new Uint8Array(44 + n).fill(128), d = new DataView(b.buffer);
  const s = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
  s(0, 'RIFF'); d.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true);
  d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true);
  d.setUint16(34, 8, true); s(36, 'data'); d.setUint32(40, n, true);
  let v = document.querySelector('ytmusic-app video, video');
  if (!v) { v = document.createElement('video'); document.body.append(v); }
  v.src = URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
  await v.play();
});
/** 20 seconds of a tone in the left ear and, unless `right` is 0, the right ear. */
const playTone = (page, { hz = 1000, left = 0.2, right = 0.2, silentFrom = 99 } = {}) => page.evaluate(async (o) => {
  const rate = 44100, n = rate * 20, d = new DataView(new ArrayBuffer(44 + n * 4));
  const s = (at, t) => [...t].forEach((c, i) => d.setUint8(at + i, c.charCodeAt(0)));
  s(0, 'RIFF'); d.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true);
  d.setUint16(22, 2, true); d.setUint32(24, rate, true); d.setUint32(28, rate * 4, true); d.setUint16(32, 4, true);
  d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) {
    const x = i / rate > o.silentFrom ? 0 : Math.sin((2 * Math.PI * o.hz * i) / rate) * 32767;
    d.setInt16(44 + i * 4, x * o.left, true);
    d.setInt16(46 + i * 4, x * o.right, true);
  }
  let v = document.querySelector('ytmusic-app video, video');
  if (!v) { v = document.createElement('video'); document.body.append(v); }
  v.volume = 1;
  v.loop = o.silentFrom === 99; // A busy computer can take longer than the tone lasts.
  v.muted = false;
  v.src = URL.createObjectURL(new Blob([d.buffer], { type: 'audio/wav' }));
  await v.play();
}, { hz, left, right, silentFrom });
/** Every call to one Rust command. */
const sent = (page, cmd) => page.evaluate((c) => (window.__sent ?? []).filter(([x]) => x === c).map(([, a]) => a), cmd);
const until = (page, f, arg) => page.waitForFunction(f, arg, { timeout: 12000 });
/** Pretends YouTube Music has loaded a song. */
async function pretend(page, id, title, artist) {
  await page.evaluate(async ([i, t, a]) => {
    const p = document.querySelector('#movie_player');
    p.getVideoData = () => ({ video_id: i, title: t, author: a });
    p.classList.remove('ad-showing');
    setInterval(() => p.classList.remove('ad-showing'), 50);
    navigator.mediaSession.metadata = new MediaMetadata({ title: t, artist: a, album: 'The Album' });
  }, [id, title, artist]);
}
const video = (page, prop) => page.evaluate((p) => document.querySelector('ytmusic-app video, video')[p], prop);

/** What a request asked for. YouTube squashes some, and those are never the ones a test is after. */
const asked = (r) => { try { return r.request().postDataJSON() ?? {}; } catch { return {}; } };
/** YouTube often won't play for a test, and then skips a song a second. This leaves each song loading, named as in the queue. */
async function holdSongs(page) {
  await page.route('**/youtubei/v1/player?**', () => {});
  await page.evaluate(() => {
    const p = document.querySelector('#movie_player'), real = p.getVideoData.bind(p);
    p.getVideoData = () => {
      const d = real(), q = [...document.querySelectorAll('ytmusic-player-queue-item')].find((e) => e.hasAttribute('selected') && !e.closest('[hidden]'))?.data;
      return d.title || !q ? d : { video_id: q.videoId, title: q.title.runs[0].text, author: q.longBylineText?.runs?.[0].text ?? '' };
    };
  });
}
async function layout(newBar) {
  const page = await open({}, { width: 1080, height: 1500 }, newBar);
  const errors = page.errors;
  await page.evaluate(() => window.ytcfg.set('LOGGED_IN', true)); // Stands in for an account.
  const list = (title, id) => ({ musicTwoRowItemRenderer: { title: { runs: [{ text: title }] }, subtitle: { runs: [{ text: 'Playlist • ' }, { text: '12 songs' }] }, navigationEndpoint: id ? { browseEndpoint: { browseId: id } } : { createPlaylistEndpoint: {} } } });
  await page.route('**/youtubei/v1/browse**', (r) => (r.request().postData()?.includes('FEmusic_liked_playlists')
    ? r.fulfill({ json: { contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ gridRenderer: { items: [list('New playlist'), list('Top songs', 'VLPL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i'), list('Rainy evenings', 'VLPLtest')] } }] } } } }] } } } })
    : r.continue()));
  await page.route('https://lrclib.net/**', (r) => r.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }));
  const flip = (name) => page.locator('#byco .panel').getByRole('switch', { name, exact: true }).click();
  const names = ['Hide Recommendations', 'Library Sidebar', 'Now Playing Sidebar', 'Compact Player', 'Next Song Preview'];
  await section(page, 'plugins');
  for (const n of names) await flip(n);
  await section(page, 'home');
  const home = page.locator('#byco-home'), side = page.locator('#byco-library'), now = page.locator('#byco-now');
  await home.locator('.pick').first().waitFor({ timeout: 8000 });
  assert.deepEqual(await home.locator('.pick strong').allTextContents(), ['Top songs', 'Rainy evenings'], 'only real playlists');
  assert.equal(await page.locator('ytmusic-two-row-item-renderer').first().isVisible(), false, 'recommendations gone');
  assert.equal(await now.count(), 0, 'nothing playing yet');

  await page.evaluate(() => { window.__same = true; });
  await side.locator('.entry', { hasText: 'Top songs' }).click();
  await page.waitForURL(/playlist\?list=PL4fGSI1pDJn6/);
  await holdSongs(page);
  const play = page.locator('ytmusic-browse-response ytmusic-responsive-list-item-renderer ytmusic-play-button-renderer').first();
  await play.waitFor({ state: 'attached' });
  await play.evaluate((e) => e.click());
  await page.waitForFunction(() => document.querySelectorAll('ytmusic-player-queue-item').length > 2 && document.querySelector('#movie_player')?.getVideoData?.().video_id, null, { timeout: 15000 });
  // Adverts hold back "played recently", and here they never finish.
  await page.evaluate(() => { const p = document.querySelector('#movie_player'); setInterval(() => p.classList.remove('ad-showing'), 50); });
  await page.waitForTimeout(2500);
  if (await page.locator('ytmusic-app-layout[player-page-open]').count()) {
    assert.equal(await now.count(), 0, 'steps aside for the song page');
    await shot(page, 'layout-song');
    const mid = await page.evaluate(() => ['#player', '#side-panel', 'ytmusic-player-page'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [q, Math.round(r.x), Math.round(r.width), Math.round(r.x + r.width / 2)]; }));
    assert.ok(Math.abs(mid[0][3] - mid[1][3]) <= 4, `artwork is centred over the queue ${JSON.stringify(mid)}`);
    assert.equal(await page.locator('#side-panel tp-yt-paper-tab').nth(2).isVisible(), false, 'Comments hidden');
  }
  await section(page, 'home');
  await now.locator('.cover').waitFor();
  await page.waitForTimeout(1200);
  await shot(page, `layout-home${newBar ? '-new' : ''}`);
  assert.equal(await page.evaluate(() => { const e = document.querySelector('ytmusic-player'); return e.getAttribute('player-ui-state') !== 'MINIPLAYER' || getComputedStyle(e).opacity === '0'; }), true, 'no floating video over the sidebar');
  const queue = await page.evaluate(() => [...document.querySelectorAll('ytmusic-player-queue-item')].filter((e) => !e.closest('[hidden]')).slice(0, 2).map((e) => e.data.title.runs[0].text));
  assert.equal(await now.locator('.name strong').textContent(), queue[0]);
  assert.equal(await now.locator('.entry strong').textContent(), queue[1]);
  assert.equal(await page.locator('#byco-next .entry strong').textContent(), queue[1]);
  assert.deepEqual((await home.locator('.pick strong').allTextContents()).slice(0, 4), ['Recent Plays', 'Top songs', 'Rainy evenings', queue[0]], 'played recently');
  for (const [width, height] of [[980, 600], [810, 1440], [720, 1280], [1920, 1000], [1080, 1500]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    const box = (q) => page.locator(q).boundingBox();
    const [l, m, r, bar] = [await box('#byco-library .side'), await box('#byco-home .home'), await box('#byco-now .side'), await box('ytmusic-app-layout > [slot=player-bar]')];
    const at = `${width} ${JSON.stringify({ l, m, r, bar })}`;
    assert.ok(l.x + l.width <= m.x && m.x + m.width <= r.x && r.x + r.width <= width && Math.max(l.y + l.height, r.y + r.height) <= bar.y, at);
    assert.ok(Math.abs(bar.width - Math.min(900, width - 24)) < 2 && Math.abs(bar.x + bar.width / 2 - width / 2) < 2, at);
    const parts = await page.evaluate(() => ['', ' #progress-bar #progressContainer', ' .content-info-wrapper'].map((q) => { const r = document.querySelector(`ytmusic-player-bar${q}`)?.getBoundingClientRect(); return r && [r.left, r.right]; }));
    if (parts[0]) assert.ok(parts[1][0] >= parts[0][0] && parts[1][1] <= parts[0][1] && parts[2][1] - parts[2][0] >= 90, `progress stays inside the bar, and the name has room ${width} ${JSON.stringify(parts)}`);
    const names = await home.locator('.pick strong').evaluateAll((all) => all.map((e) => [e.textContent, e.closest('.pick').clientWidth, e.clientWidth, e.scrollWidth]));
    assert.ok(names.every(([, tile, room, needs]) => tile >= 175 && needs <= room), `names on Home aren't cut off at ${width}: ${JSON.stringify(names)}`);
    await shot(page, `layout-${width}${newBar ? '-new' : ''}`);
  }
  // The card only shows where there's room beside the player.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.locator('#byco-next .entry').click();
  await page.waitForFunction((t) => document.querySelector('#byco-now')?.shadowRoot.querySelector('.name strong').textContent === t, queue[1], { timeout: 8000 });
  await section(page, 'plugins');
  await shot(page, 'layout-plugins');
  for (const n of names) await flip(n);
  await section(page, 'home');
  await page.locator('ytmusic-two-row-item-renderer').first().waitFor();
  assert.equal(await page.locator('#byco-home, #byco-library, #byco-now, #byco-next').count(), 0);
  assert.equal(await page.evaluate(() => [...document.documentElement.classList].filter((c) => /byco-(left|right|own|at|compact|next)/.test(c)).join()), '', 'nothing left behind');
  assert.equal(await page.evaluate(() => window.__same), true, 'page never reloaded');
  assert.deepEqual(errors, []);
}

/** Pages end above the player, and nothing in it or beside it covers anything else. */
async function tidy(lowRam) {
  const on = (options = {}) => ({ enabled: true, options });
  const page = await open({ lowRam, plugins: { 'library-sidebar': on(), 'now-playing-sidebar': on(), 'compact-player': on({ width: 900 }), 'next-song-preview': on(), 'hide-recommendations': { enabled: false, options: {} } } }, { width: 1600, height: 880 }, false);
  await page.evaluate(() => document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click());
  await page.waitForFunction(() => document.querySelectorAll('ytmusic-player-queue-item').length > 2, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  if (await page.locator('ytmusic-app-layout[player-page-open]').count()) await page.locator('ytmusic-player-bar .toggle-player-page-button').click();
  await section(page, 'explore');
  await page.waitForTimeout(3000);
  await page.evaluate(() => scrollTo(0, 300));
  const volume = page.locator('ytmusic-player-bar .volume').first();
  await volume.hover();
  await page.waitForTimeout(600);
  await shot(page, `tidy-${lowRam ? 'low' : 'normal'}`);
  const seen = await page.evaluate(() => {
    const bar = document.querySelector('ytmusic-player-bar');
    const row = [...bar.querySelectorAll('ytmusic-like-button-renderer, .menu, #volume-slider, .volume, .repeat, .shuffle, .toggle-player-page-button')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 1).map((r) => [Math.round(r.left), Math.round(r.right)]).sort((a, b) => a[0] - b[0]);
    const r = bar.getBoundingClientRect(), under = document.elementFromPoint(r.right + 30, r.top + 30);
    return { row, slider: bar.querySelector('#volume-slider').getBoundingClientRect().width, under: !!under?.closest('#content'), bar: r.left };
  });
  assert.ok(seen.slider >= 90, `the volume slider shows: ${seen.slider}`);
  assert.ok(seen.row.every(([, end], i) => end <= (seen.row[i + 1]?.[0] ?? Infinity)), `the player's buttons don't overlap: ${JSON.stringify(seen.row)}`);
  assert.equal(seen.under, false, 'the page doesn’t carry on around the player');
  const card = page.locator('#byco-next .next-card');
  const box = await card.boundingBox();
  assert.ok(box.x + box.width <= seen.bar && box.y > 880 - 88, `the next song sits beside the player: ${JSON.stringify(box)}`);
  await page.setViewportSize({ width: 1060, height: 760 });
  await page.waitForTimeout(500);
  assert.equal(await card.isVisible(), false, 'gone where it would cover something');
  assert.deepEqual(page.errors, []);
}

async function fits(newBar) {
  const page = await open({}, { width: 980, height: 600 }, newBar);
  await page.evaluate(() => document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click());
  await page.locator('ytmusic-app-layout[player-page-open]').waitFor();
  await page.waitForTimeout(800);
  for (const [width, height] of [[980, 600], [720, 1280], [810, 1440], [1080, 1840], [1920, 1000]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(500);
    const box = (q) => page.locator(q).boundingBox();
    const [nav, art, tabs, bar] = [await box('#byco nav'), await box('ytmusic-player-page #player'), await box('ytmusic-player-page #side-panel'), await box('ytmusic-app-layout > [slot=player-bar]')];
    await shot(page, `player-${newBar ? 'new-' : ''}${width}`);
    const at = `${width}x${height} ${JSON.stringify({ nav, art, tabs, bar })}`;
    assert.ok(nav.y + nav.height <= Math.min(art.y, tabs.y) && Math.max(art.y + art.height, tabs.y + tabs.height) <= bar.y && bar.y + bar.height <= height, at);
    assert.ok(height > width ? art.y + art.height <= tabs.y : art.x + art.width <= tabs.x, at);
    const buttons = await page.locator('#byco nav button').evaluateAll((all) => all.map((e) => e.getBoundingClientRect()).map((r) => [r.left, r.right]));
    const across = [await box('#byco-wordmark'), ...buttons.map(([left, right]) => ({ x: left, width: right - left })), await box('ytmusic-nav-bar ytmusic-search-box'), await box('ytmusic-nav-bar .right-content > :first-child'), await box('#byco-window .window-buttons')];
    const row = across.filter((r) => r?.width).map((r) => [Math.round(r.x), Math.round(r.x + r.width)]).sort((x, y) => x[0] - y[0]);
    assert.ok(row.every(([, end], i) => end <= (row[i + 1]?.[0] ?? nav.x + nav.width)), `nothing in the top row overlaps at ${width}: ${JSON.stringify(row)}`);
    const search = await box('ytmusic-nav-bar ytmusic-search-box');
    assert.ok(search.width >= 110, `room to search at ${width}: ${search.width}`);
  }
  const id = () => page.evaluate(() => document.querySelector('#movie_player').getVideoData().video_id);
  const first = await id();
  await page.evaluate(() => window.__byco.command('next'));
  await page.waitForFunction((was) => document.querySelector('#movie_player').getVideoData().video_id !== was, first, { timeout: 8000 });
  await section(page, 'home');
  await page.locator('ytmusic-app-layout:not([player-page-open])').waitFor();
  // A full-screen window can't be resized, and this one is about to be.
  await page.evaluate(() => { Element.prototype.requestFullscreen = async () => {}; });
  // Lyrics pressed right after a skip, before YouTube Music knows the new song's title.
  assert.equal(await page.evaluate(async () => {
    window.__byco.command('next');
    const p = document.querySelector('#movie_player');
    for (let i = 0; p.getVideoData().title && i < 2000; i++) await new Promise((r) => setTimeout(r, 1));
    const title = p.getVideoData().title;
    document.querySelector('#byco').shadowRoot.querySelector('nav [data-id=lyrics]').click();
    return title;
  }), '', 'caught between two songs');
  await page.locator('#byco-stage .stage[data-layout=lyrics] .lyrics').waitFor();
  for (const [width, height] of [[980, 600], [720, 1280], [810, 1440], [980, 1840], [1600, 900]]) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(300);
    const outside = await page.locator('#byco-stage .song').evaluate((card) => {
      const c = card.getBoundingClientRect();
      return [...card.querySelectorAll('.cover-art, .buttons button, .seek output, .seek input')].map((e) => [e.ariaLabel || e.className || e.tagName, e.getBoundingClientRect()])
        .filter(([, r]) => r.left < c.left || r.right > c.right || r.bottom > innerHeight).map(([n, r]) => `${n} ${Math.round(r.left - c.left)} to ${Math.round(r.right - c.left)} of ${Math.round(c.width)}`);
    });
    await shot(page, `glass-${newBar ? 'new-' : ''}${width}x${height}`);
    assert.deepEqual(outside, [], `everything is on the card at ${width}x${height}`);
  }
  // Shuffle and repeat press YouTube Music's own buttons, in both of its player bars.
  const repeat = page.locator('#byco-stage').getByRole('button', { name: 'Repeat' });
  assert.equal(await repeat.getAttribute('aria-pressed'), 'false');
  await repeat.click();
  await page.locator('#byco-stage button[aria-label=Repeat][aria-pressed=true]').waitFor({ timeout: 4000 });
  assert.deepEqual(page.errors, []);
}

const tests = {
  async 'YouTube Music’s offers are declined, never accepted'() {
    const page = await open();
    await page.evaluate(() => {
      window.__pressed = [];
      document.addEventListener('click', (e) => {
        const b = e.target.closest?.('ytmusic-mealbar-promo-renderer yt-button-renderer');
        if (b) window.__pressed.push(b.classList.contains('dismiss-button') ? 'no' : 'yes');
      }, true);
      document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click();
    });
    await page.waitForFunction(() => window.__pressed.length, null, { timeout: 30000 });
    await page.locator('ytmusic-mealbar-promo-renderer').waitFor({ state: 'hidden', timeout: 8000 });
    await page.waitForTimeout(1500);
    assert.deepEqual([...new Set(await page.evaluate(() => window.__pressed))], ['no']);
    assert.deepEqual(page.errors, []);
  },
  async 'the window moves by its top bar, and its own buttons work'() {
    const page = await open({}, { width: 1400, height: 800 });
    const acts = async () => (await sent(page, 'window_act')).map((a) => a.action).filter((a) => a !== 'look');
    assert.deepEqual(await acts(), ['drawn']);
    for (const name of ['Minimize', 'Maximize', 'Close']) await page.locator('#byco-window').getByRole('button', { name }).click();
    assert.deepEqual((await acts()).splice(1), ['minimize', 'maximize', 'close']);
    // Empty glass moves it; the search box, menu, logo and page don't.
    await page.mouse.click(340, 40);
    assert.equal((await acts()).at(-1), 'drag');
    await page.mouse.dblclick(340, 40, { delay: 20 });
    assert.equal((await acts()).at(-1), 'maximize');
    const before = (await acts()).length;
    await page.locator('ytmusic-search-box input').first().click();
    await page.locator('#byco-wordmark').click();
    await page.locator('#byco nav .tools').click();
    await shot(page, 'folder');
    await page.mouse.click(700, 500);
    assert.equal(await page.locator('#byco .folder').isVisible(), false, 'pressing elsewhere shuts the folder');
    assert.equal((await acts()).length, before);
    assert.deepEqual(page.errors, []);
  },
  async 'every section opens, and Home/Explore/Library use the page router'() {
    const page = await open();
    await page.evaluate(() => { window.__sameDocument = true; });
    await shot(page, 'home');
    const caught = await page.evaluate(() => {
      const bad = [];
      for (let x = 20; x < innerWidth; x += 60) for (let y = 150; y < innerHeight; y += 60) {
        const e = document.elementFromPoint(x, y);
        if (e?.closest('#guide, #mini-guide, #mini-guide-background')) bad.push([x, y]);
      }
      return bad.length;
    });
    assert.equal(caught, 0, 'the hidden side menu must not catch clicks');
    for (const id of ['plugins', 'themes', 'marketplace', 'lyrics', 'visualizers', 'performance', 'account', 'settings']) {
      await section(page, id);
      await page.locator('#byco .panel h1').waitFor();
      assert.equal(await page.locator('#byco button[aria-current]').getAttribute('data-id'), id);
      assert.equal(await page.locator('#byco .folder').isVisible(), false, 'the folder shuts');
      await page.waitForTimeout(150);
      await shot(page, id);
    }
    // A guest's Library is their own.
    await section(page, 'library');
    await page.locator('#byco .panel').getByRole('heading', { name: 'Your Library' }).waitFor();
    assert.equal(await page.locator('#byco button[aria-current]').getAttribute('data-id'), 'library');
    await page.evaluate(() => window.ytcfg.set('LOGGED_IN', true));
    for (const [id, path] of [['explore', '/explore'], ['library', '/library'], ['home', '/']]) {
      await section(page, id);
      await page.waitForURL(`https://music.youtube.com${path}`);
      assert.equal(await page.locator('#byco .panel').isVisible(), false, 'Tunepane page closes');
    }
    assert.equal(await page.evaluate(() => window.__sameDocument), true, 'page never reloaded');
    assert.deepEqual(page.errors, []);
  },
  async 'plugins control the player, stop cleanly and are remembered'() {
    const page = await open();
    await playSilence(page);
    await section(page, 'plugins');
    const panel = page.locator('#byco .panel');
    const speed = panel.locator('article', { hasText: 'Playback Speed' });
    await speed.getByRole('switch', { name: 'Playback Speed' }).click();
    await speed.getByRole('slider').evaluate((e) => { e.value = '1.5'; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); });
    assert.equal(await video(page, 'playbackRate'), 1.5);
    await playSilence(page);
    await page.waitForTimeout(200);
    assert.equal(await video(page, 'playbackRate'), 1.5, 'kept for the next song');
    await page.waitForTimeout(500);
    assert.equal((await saved(page)).plugins['playback-speed'].options.speed, 1.5);
    await panel.getByRole('switch', { name: 'Auto Replay' }).click();
    assert.equal(await video(page, 'loop'), true);
    await panel.getByRole('switch', { name: 'Auto Replay' }).click();
    assert.equal(await video(page, 'loop'), false);
    await speed.getByRole('switch', { name: 'Playback Speed' }).click();
    assert.equal(await video(page, 'playbackRate'), 1);
    await page.waitForTimeout(200);
    assert.equal(await video(page, 'playbackRate'), 1, 'stays off');
    await page.evaluate(() => window.__byco.command('toggle'));
    assert.equal(await video(page, 'paused'), true, 'tray pause');
    assert.deepEqual(page.errors, []);
  },
  async 'guests can switch adverts off, and nothing changes for anyone signed in'() {
    const page = await open();
    const answer = JSON.stringify({ videoDetails: { title: 'A song' }, adPlacements: [1], playerAds: [2], playerResponse: { adSlots: [3], streamingData: { x: 1 } } });
    const read = () => page.evaluate(async (a) => [JSON.parse(a), await new Response(a).json()].map((x) => JSON.stringify(x)), answer);
    const name = 'Ad-free for Guests', clean = JSON.stringify({ videoDetails: { title: 'A song' }, playerResponse: { streamingData: { x: 1 } } });
    assert.deepEqual(await read(), [answer, answer], 'off until it’s switched on');
    await section(page, 'plugins');
    const button = page.locator('#byco .panel').getByRole('switch', { name, exact: true });
    await button.click();
    assert.deepEqual(await read(), [clean, clean]);

    // An advert that got through: silenced and ended, then the sound comes back for the song.
    await playTone(page);
    const v = () => page.evaluate(() => { const v = document.querySelector('video'); return { muted: v.muted, loop: v.loop, left: v.duration - v.currentTime }; });
    const before = await v();
    await page.evaluate(() => { document.querySelector('#movie_player').classList.add('ad-showing'); document.querySelector('video').dispatchEvent(new Event('playing')); });
    await page.waitForTimeout(200);
    const during = await v();
    assert.equal(during.muted, true);
    assert.ok(during.left < 0.5, `${during.left} s of it left`);
    await page.evaluate(() => { document.querySelector('#movie_player').classList.remove('ad-showing'); document.querySelector('video').dispatchEvent(new Event('playing')); });
    await page.waitForTimeout(200);
    const after = await v();
    assert.deepEqual([after.muted, after.loop], [false, before.loop]);

    await button.click();
    assert.deepEqual(await read(), [answer, answer], 'back as it was');
    await page.evaluate(() => window.ytcfg.set('LOGGED_IN', true));
    await button.click();
    assert.deepEqual(await read(), [answer, answer], 'rests while signed in');
    await page.locator('#byco .panel').getByText('Resting while you’re signed in').waitFor();
    assert.deepEqual(page.errors, []);
  },
  async 'sleep timer pauses the music and does not restart at launch'() {
    const on = { enabled: true, options: { minutes: 5, finishSong: false } };
    const page = await open({ plugins: { 'sleep-timer': on } });
    assert.equal((await saved(page)).plugins['sleep-timer'].enabled, false);
    await playSilence(page);
    await section(page, 'plugins');
    await page.evaluate(() => {
      const real = window.setTimeout;
      window.setTimeout = (f, ms, ...a) => real(f, ms === 300000 ? 400 : ms, ...a);
    });
    await page.locator('#byco .panel').getByRole('switch', { name: 'Sleep Timer' }).click();
    assert.match(await page.locator('#byco .panel article', { hasText: 'Sleep Timer' }).locator('.status').textContent(), /Pauses at/);
    assert.equal(await video(page, 'paused'), false);
    await page.waitForTimeout(800);
    assert.equal(await video(page, 'paused'), true);
  },
  async 'settings survive a reload; startup page, accent and Low RAM Mode apply'() {
    const page = await open({ lowRam: true, theme: 'mono', plugins: { 'startup-page': { enabled: true, options: { page: 'explore' } } } });
    await page.waitForURL('https://music.youtube.com/explore');
    const look = await page.evaluate(() => {
      const s = document.documentElement;
      return [s.classList.contains('byco-low-ram'), s.style.getPropertyValue('--b-p'), s.style.getPropertyValue('--b-on-p')];
    });
    assert.deepEqual(look, [true, '#e5e5e5', '#000']);
    await section(page, 'themes');
    await page.locator('#byco .panel').getByRole('button', { name: 'Forest', exact: true }).click();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#byco nav').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--b-p')), '#65a30d');
  },
  async 'a reset goes back to our own look straight away'() {
    const page = await open({ theme: 'mono', lowRam: true, closeToTray: false, plugins: { 'auto-replay': { enabled: true, options: {} }, 'compact-player': { enabled: true, options: { width: 1200 } } } });
    const panel = page.locator('#byco .panel');
    const look = () => page.evaluate(() => { const r = document.documentElement; return { left: r.classList.contains('byco-left'), compact: r.classList.contains('byco-compact'), bar: r.style.getPropertyValue('--byco-bar'), lowRam: r.classList.contains('byco-low-ram') }; });
    assert.deepEqual(await look(), { left: false, compact: true, bar: '1200px', lowRam: true });
    await section(page, 'settings');
    await panel.getByRole('button', { name: 'Reset settings' }).click();
    assert.equal((await look()).left, false, 'asks first');
    await panel.getByRole('button', { name: 'Click again to reset' }).click();
    await panel.getByRole('button', { name: 'Settings reset' }).waitFor();
    assert.deepEqual(await look(), { left: true, compact: true, bar: '900px', lowRam: false });
    assert.equal(await page.locator('#byco-library .side').isVisible(), true);
    assert.equal(await panel.getByRole('switch', { name: 'Keep playing when I close the window' }).getAttribute('aria-checked'), 'true', 'the page shows what was reset');
    await page.waitForTimeout(600);
    const s = await saved(page);
    assert.equal(s.theme, 'byco');
    assert.deepEqual(Object.keys(s.plugins).filter((id) => s.plugins[id].enabled).sort(), ['album-colours', 'compact-player', 'hide-recommendations', 'library-sidebar', 'next-song-preview', 'now-playing-sidebar']);
    assert.deepEqual(page.errors, []);
  },
  async 'every built-in theme draws, and the tray can always go back to the default'() {
    const page = await open();
    await section(page, 'themes');
    for (const name of ['Northern Lights', 'Black', 'Ember', 'Deep Sea', 'Neon', 'Forest', 'Mono']) {
      await page.locator('#byco .theme', { hasText: name }).click();
      await page.waitForTimeout(400);
      await shot(page, `theme-${name.replace(' ', '-')}`);
    }
    await page.locator('#byco .theme', { hasText: 'Northern Lights' }).click();
    assert.equal(await page.locator('#byco-bg .blob').count(), 3);
    await section(page, 'home');
    await page.waitForTimeout(600);
    await shot(page, 'theme-home');
    assert.ok((await page.locator('ytmusic-two-row-item-renderer').first().boundingBox()).height > 100, 'albums still laid out');
    const place = () => page.locator('#byco-bg .blob').first().evaluate((e) => getComputedStyle(e).transform);
    const from = await place();
    await page.waitForTimeout(1500);
    assert.notEqual(await place(), from, 'aurora moves');
    await page.evaluate(() => window.__byco.hidden(true));
    assert.equal(await page.locator('#byco-bg').isVisible(), false, 'nothing drawn while hidden');
    await page.evaluate(() => { window.__byco.hidden(false); window.__byco.command('defaultTheme'); });
    assert.equal(await page.locator('#byco-bg .blob').count(), 0);
    assert.equal((await saved(page)).theme, 'byco');
    assert.deepEqual(page.errors, []);
  },
  async 'editor changes the app live, saves, exports, imports and deletes'() {
    const page = await open();
    await section(page, 'themes');
    const panel = page.locator('#byco .panel');
    const look = (name) => page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
    const set = (label, value) => panel.getByLabel(label, { exact: true }).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, value);
    await panel.getByRole('button', { name: 'Customise Tunepane' }).click();
    await set('Accent', '#ff0055');
    await set('Round corners', '3');
    await set('Font', 'Georgia');
    assert.deepEqual([await look('--b-p'), await look('--b-r')], ['#ff0055', '3px']);
    assert.match(await look('--b-font'), /^"Georgia"/);
    await panel.getByLabel('Custom CSS').fill('h1 { letter-spacing: 9px } ytmusic-nav-bar { outline: 3px solid red }');
    await page.waitForTimeout(900);
    const effect = () => page.evaluate(() => [getComputedStyle(document.querySelector('ytmusic-nav-bar')).outlineWidth, getComputedStyle(document.querySelector('#byco').shadowRoot.querySelector('h1')).letterSpacing]);
    assert.deepEqual(await effect(), ['3px', '9px'], 'custom CSS reaches both parts');
    await panel.getByLabel('Custom CSS').fill('body { background: \\75rl(https://example.com/x) }');
    await panel.getByText('can’t load files from the internet').waitFor();
    await page.waitForTimeout(600);
    assert.match((await saved(page)).themes[0].css, /letter-spacing/, 'unsafe CSS is not saved');

    await panel.getByLabel('Backdrop', { exact: true }).selectOption('image');
    const png = Buffer.from(await page.evaluate(async () => {
      const c = new OffscreenCanvas(3000, 1500), g = c.getContext('2d');
      const f = g.createLinearGradient(0, 0, 3000, 1500); f.addColorStop(0, '#f97316'); f.addColorStop(1, '#1d4ed8');
      g.fillStyle = f; g.fillRect(0, 0, 3000, 1500);
      return [...new Uint8Array(await (await c.convertToBlob()).arrayBuffer())];
    }));
    const upload = async (name, file) => {
      const chooser = page.waitForEvent('filechooser');
      await panel.getByRole('button', { name }).click();
      await (await chooser).setFiles(file);
    };
    await upload('Choose picture', { name: 'me.png', mimeType: 'image/png', buffer: png });
    await page.waitForFunction(() => document.querySelector('#byco-bg img')?.naturalWidth === 2560);
    await set('Blur', '0');
    await page.waitForTimeout(1000);
    await shot(page, 'theme-picture');

    await panel.getByRole('button', { name: 'Export theme' }).click();
    await panel.getByText('Saved to').waitFor();
    const file = await page.evaluate(() => window.__exported);
    assert.ok(JSON.parse(file).wallpaper.length > 1000, 'wallpaper travels with the theme');
    const theme = { name: 'shared.tunepane-theme', mimeType: 'application/json', buffer: Buffer.from(file) };
    await upload('Import theme', theme);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('fake-rust')).themes.length === 2);
    const [a, b] = (await saved(page)).themes;
    assert.deepEqual({ ...b, id: '' }, { ...a, id: '' }, 'comes back the same');
    const bad = JSON.parse(file);
    bad.theme.css = '@import "https://example.com/x.css";';
    await upload('Import theme', { ...theme, buffer: Buffer.from(JSON.stringify(bad)) });
    await panel.getByText('That theme wasn’t added').waitFor();
    await upload('Import theme', { ...theme, buffer: Buffer.from('hello') });
    await panel.getByText('isn’t a Tunepane theme file').waitFor();

    await panel.getByRole('button', { name: 'Delete' }).click();
    await panel.getByRole('button', { name: /Click again/ }).click();
    const after = await saved(page);
    assert.deepEqual([after.themes.length, after.theme], [1, 'byco']);
    assert.equal(await page.locator('#byco-bg .light').count(), 1);
    assert.deepEqual(page.errors, []);
  },
  async 'the glass takes its colours from the album art, and turns solid in Low RAM Mode'() {
    const page = await open();
    assert.equal(await page.locator('#byco-bg .light').count(), 1, 'light before anything plays');
    await page.evaluate(() => document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click());
    await page.waitForFunction(() => navigator.mediaSession.metadata?.artwork?.length, null, { timeout: 15000 });
    await playSilence(page);
    await page.locator('#byco-bg img').waitFor({ state: 'attached', timeout: 5000 });
    await page.waitForTimeout(1200);
    await shot(page, 'theme-album');
    const blur = () => page.locator('ytmusic-app-layout > [slot=player-bar]').evaluate((e) => getComputedStyle(e).backdropFilter);
    assert.match(await blur(), /blur/);
    await section(page, 'performance');
    await page.locator('#byco .panel').getByRole('switch', { name: 'Low RAM Mode' }).click();
    assert.equal(await blur(), 'none');
    assert.equal(await page.locator('#byco-bg').count(), 0);
    await shot(page, 'low-ram');
  },
  async 'sound plugins change what reaches the speakers, live, and switch off cleanly'() {
    const page = await open();
    await playTone(page, { hz: 62 });
    await section(page, 'plugins');
    const panel = page.locator('#byco .panel');
    const flip = (name) => panel.getByRole('switch', { name, exact: true }).click();
    const slide = (scope, label, value) => scope.getByLabel(label, { exact: true }).evaluate((e, v) => { e.value = v; e.dispatchEvent(new Event('input')); }, String(value));
    const near = async (want, what, by = 1.2) => {
      await page.waitForTimeout(700);
      const [l] = await heard(page);
      assert.ok(Math.abs(l - want) <= by, `${what}: heard ${l} dB, expected about ${want} ${await soundState(page)}`);
    };
    assert.equal(await page.evaluate(() => window.__out), undefined, 'sound is untouched while everything is off');
    const base = -17; // A 0.2 sine.
    const eq = panel.locator('article', { hasText: 'Equaliser' }).first();
    await flip('Equaliser');
    await near(base, 'flat equaliser');
    await flip('Prevent distortion');
    await slide(eq, '62 hertz', 9);
    await near(base + 9, '62 Hz raised');
    await flip('Prevent distortion');
    await near(base, 'headroom kept');
    await eq.getByLabel('Bands').selectOption('31');
    assert.equal(await eq.locator('.bands input').count(), 31);
    await slide(eq, '63 hertz', -10);
    await near(base - 10, '31 bands', 2);
    await shot(page, 'sound');
    await flip('Equaliser');
    await near(base, 'equaliser off');

    const boost = panel.locator('article', { hasText: 'Volume Booster' });
    await flip('Volume Booster');
    await slide(boost, 'Volume', 200);
    await near(base + 6, 'boosted to 200%');
    await flip('Volume Booster');
    await flip('Bass and Treble');
    await slide(panel.locator('article', { hasText: 'Bass and Treble' }), 'Bass', -12);
    await page.waitForTimeout(700);
    assert.ok((await heard(page))[0] < base - 7, 'bass lowered');
    await flip('Bass and Treble');

    await playTone(page, { left: 0.4, right: 0 });
    await flip('Mono Sound');
    await page.waitForTimeout(700);
    const [l, r] = await heard(page);
    assert.ok(Math.abs(l - r) < 0.5 && r > -30, `both ears: ${l} and ${r}`);
    await flip('Mono Sound');

    await playTone(page, { left: 0.02, right: 0.02 });
    await flip('Volume Normaliser');
    await page.waitForTimeout(4500);
    assert.ok((await heard(page))[0] > -34, `quiet song raised: ${await heard(page)}`);
    await flip('Volume Normaliser');
    await flip('Compressor');
    await playTone(page, { left: 0.9, right: 0.9 });
    await page.waitForTimeout(700);
    assert.ok((await heard(page))[0] > -40, 'compressor lets sound through');
    await flip('Compressor');

    await playTone(page, { silentFrom: 1 });
    await flip('Silence Skipper');
    await page.waitForTimeout(6000);
    assert.ok(await video(page, 'currentTime') > 8, `silence skipped: ${await video(page, 'currentTime')}`);
    await flip('Silence Skipper');
    await playTone(page);
    await flip('Smooth Fades');
    await page.evaluate(() => { document.querySelector('ytmusic-app video, video').currentTime = 19.2; });
    await page.waitForTimeout(500);
    assert.ok((await heard(page))[0] < base - 6, 'fades out at the end');
    assert.deepEqual(page.errors, []);
  },
  async 'lyrics follow the music, word by word'() {
    const page = await open();
    let asked = '';
    await page.route('https://lrclib.net/**', (r) => {
      asked = r.request().url();
      return r.fulfill({ json: [
        { trackName: 'Paper Boats', artistName: 'The Testers', duration: 300, syncedLyrics: '[00:01.00]wrong version', plainLyrics: '' },
        { trackName: 'Paper Boats', artistName: 'The Testers', duration: 20, plainLyrics: '', syncedLyrics: '[00:01.00]first line of the test\n[00:05.00]<00:05.00>second <00:06.00>line <00:07.00>timed\n[00:09.00]\n[00:11.00]the very last line' },
      ], headers: { 'access-control-allow-origin': '*' } });
    });
    await page.evaluate(() => document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click());
    await page.locator('ytmusic-app-layout[player-page-open]').waitFor();
    await page.locator('#side-panel tp-yt-paper-tab').nth(1).waitFor();
    // A stand-in player: real songs can't stream where this runs, so the real one keeps resetting.
    await page.evaluate(() => {
      document.querySelector('#movie_player').id = 'real_player';
      const p = document.createElement('div');
      p.id = 'movie_player';
      p.getVideoData = () => ({ video_id: 'test', title: 'The Testers - Paper Boats (Official Video)', author: 'The Testers' });
      p.getDuration = () => 20;
      document.body.prepend(p, document.createElement('video'));
    });
    await playTone(page);
    await page.locator('#side-panel tp-yt-paper-tab').nth(1).click();
    const panel = page.locator('#byco-lyrics');
    const settings = page.locator('#byco .panel');
    await panel.locator('.line').first().waitFor();
    assert.match(decodeURIComponent(asked), /track_name=Paper\+Boats&artist_name=The\+Testers$/);
    const seek = async (t) => { await page.evaluate((x) => { document.querySelector('ytmusic-app video, video').currentTime = x; }, t); await page.waitForTimeout(350); };
    const active = async () => ((await panel.locator('.line.active').count()) ? panel.locator('.line.active').textContent() : '');
    await seek(1.2);
    assert.equal(await active(), 'first line of the test');
    await seek(6.2);
    assert.equal(await active(), 'second line timed');
    const fill = await panel.locator('.line.active span').evaluateAll((all) => all.map((e) => parseFloat(getComputedStyle(e).backgroundPositionX)));
    assert.ok(fill[0] === 0 && fill[1] > 0 && fill[1] < 100 && fill[2] === 100, `words filled: ${fill}`);
    await shot(page, 'karaoke');
    await panel.locator('.line.active', { has: page.getByRole('img', { name: 'Music' }) }).waitFor({ timeout: 5000 }); // Moves on by itself.
    await panel.locator('.line').first().click();
    await page.waitForTimeout(300);
    assert.equal(await active(), 'first line of the test', 'clicking a line jumps there');
    await panel.getByRole('button', { name: 'Settings' }).click();
    assert.equal(await panel.locator('.line').count(), 0, 'nothing runs behind a Tunepane page');
    await settings.getByLabel(/^Timing/).evaluate((e) => { e.value = '-4'; e.dispatchEvent(new Event('change')); });
    await settings.getByRole('button', { name: 'Show lyrics' }).click();
    const glass = page.locator('#byco-stage');
    await glass.getByText('Lyric Glass').waitFor();
    await page.waitForFunction(() => document.fullscreenElement?.id === 'byco-stage');
    await glass.locator('.line.active', { hasText: 'second line timed' }).waitFor({ timeout: 2000 }); // Timing can be shifted.
    await page.waitForTimeout(500);
    await shot(page, 'lyric-glass');
    await glass.getByRole('button', { name: 'Exit fullscreen' }).click();
    await glass.waitFor({ state: 'detached' });
    await panel.getByRole('button', { name: 'Fullscreen' }).click();
    await glass.locator('.line').first().waitFor();
    await glass.getByRole('button', { name: 'Back to Tunepane' }).click();
    await glass.waitFor({ state: 'detached' });
    await page.locator('#side-panel tp-yt-paper-tab').first().click();
    await page.locator('#side-panel ytmusic-tab-renderer').waitFor();
    assert.equal(await panel.isVisible(), false, 'other tabs are YouTube Music’s own');
    await section(page, 'lyrics');
    await glass.locator('.line').first().waitFor();
    assert.deepEqual(page.errors, []);
  },
  async 'performance polling stops when the page closes'() {
    const page = await open();
    await section(page, 'performance');
    await page.locator('#byco .panel', { hasText: '412 MB' }).waitFor();
    await section(page, 'settings');
    const count = () => page.evaluate(() => window.__calls.filter((c) => c === 'perf_stats').length);
    const before = await count();
    await page.waitForTimeout(2600);
    assert.equal(await count(), before);
  },
  async 'updates are found, offered with one button, and can be switched off'() {
    const page = await open();
    await section(page, 'settings');
    const panel = page.locator('#byco .panel');
    await panel.getByRole('button', { name: 'Check for updates' }).click();
    await panel.getByText('You have the newest version.').waitFor();
    await page.evaluate(() => { window.__update = { version: '9.9.0' }; });
    await panel.getByRole('button', { name: 'Check for updates' }).click();
    await panel.getByText('Tunepane 9.9.0 is ready.').waitFor();
    await shot(page, 'settings-update');
    await panel.getByRole('button', { name: 'Restart and update' }).click();
    await page.waitForFunction(() => window.__calls.includes('update_install'));
    await panel.getByLabel('Update automatically').click();
    assert.equal(await panel.getByLabel('Update automatically').isChecked(), false);
    assert.deepEqual(page.errors, []);
  },
  async 'visualizers draw the sound that is playing, at any volume, and rest when it stops'() {
    const page = await open();
    await playTone(page, { hz: 62 });
    await section(page, 'visualizers');
    const panel = page.locator('#byco .panel');
    // How much is drawn in the left and right half of a canvas.
    const ink = (canvas) => canvas.evaluate((c) => {
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      const half = [0, 0];
      for (let i = 3; i < data.length; i += 4) if (data[i] > 40) half[((i >> 2) % c.width) * 2 < c.width ? 0 : 1]++;
      return half;
    });
    const canvas = panel.locator('canvas');
    await page.waitForTimeout(1500);
    const [low, high] = await ink(canvas);
    assert.ok(low > high * 3, `a low note belongs on the left: ${low} ${high}`);
    await shot(page, 'visual-page');
    await page.evaluate(() => { document.querySelector('video').volume = 0.1; });
    await page.waitForTimeout(3000);
    const [quiet] = await ink(canvas);
    assert.ok(quiet > low * 0.6, `still fills the screen at a low volume: ${quiet} of ${low}`);
    await page.evaluate(() => { document.querySelector('video').volume = 1; });
    for (const style of ['mirror', 'wave', 'hills', 'dots', 'sparks']) {
      await panel.getByLabel('Style').selectOption(style);
      await page.waitForTimeout(700);
      const [a, b] = await ink(canvas);
      assert.ok(a + b > 100, `${style} draws something`);
    }
    await panel.getByLabel('Style').selectOption('bars');
    await panel.getByRole('switch', { name: 'Show above the player bar' }).click();
    const strip = page.locator('#byco-strip canvas');
    await strip.waitFor();
    await page.waitForTimeout(800);
    assert.ok((await ink(strip))[0] > 20, 'strip moves too');
    await section(page, 'performance');
    await page.locator('#byco .panel').getByRole('switch', { name: 'Low RAM Mode' }).click();
    assert.equal(await strip.count(), 0, 'hidden in Low RAM Mode');
    // Nothing listens any more, so the sound must carry on untouched.
    await page.evaluate(() => { document.querySelector('video').volume = 1; });
    await page.waitForTimeout(400);
    const [l] = await heard(page);
    assert.ok(Math.abs(l + 17) < 1.2, `sound unchanged: ${l}`);
    assert.deepEqual(page.errors, []);
  },
  async 'Now Playing fills the window, in every layout, with working buttons'() {
    const page = await open({}, { width: 1280, height: 800 });
    await page.route('https://lrclib.net/**', (r) => r.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }));
    await page.evaluate(() => document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click());
    await page.waitForFunction(() => navigator.mediaSession.metadata?.artwork?.length, null, { timeout: 15000 });
    await playTone(page, { hz: 220 });
    await page.keyboard.press('Control+Shift+F');
    const stage = page.locator('#byco-stage .stage');
    await stage.waitFor();
    await page.waitForFunction(() => document.querySelector('#byco-stage').shadowRoot.querySelector('.cover-art img').naturalWidth > 100, null, { timeout: 8000 });
    const title = await page.evaluate(() => document.querySelector('ytmusic-player-queue-item[selected]').data.title.runs[0].text);
    assert.equal(await stage.locator('h1').textContent(), title);
    for (const layout of ['ring', 'lyrics', 'cover']) {
      // Lyric Glass has a button of its own to go back.
      if (await stage.getAttribute('data-layout') === 'lyrics') await stage.getByRole('button', { name: 'Cover view' }).click();
      else await stage.locator(`[data-id=${layout}]`).click();
      for (const [width, height] of [[980, 600], [1080, 1800], [1920, 1000], [1280, 800]]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(250);
        const bad = await stage.evaluate((s) => [...s.querySelectorAll('.cover-art, h1, .seek, .buttons, .words .lines')].filter((e) => e.offsetParent).map((e) => [e.className || e.tagName, e.getBoundingClientRect()])
          .filter(([, r]) => r.left < 0 || r.right > innerWidth + 1 || r.top < 60 || r.bottom > innerHeight).map(([n, r]) => `${n} ${JSON.stringify(r)}`));
        assert.deepEqual(bad, [], `${layout} at ${width}x${height}`);
        if (width < 1200 && height > 700 || width === 1280) await shot(page, `stage-${layout}-${width}`);
      }
    }
    await stage.getByRole('button', { name: 'Play or pause' }).click();
    assert.equal(await page.evaluate(() => document.querySelector('video').paused), true);
    await stage.getByRole('button', { name: 'Fullscreen' }).click();
    await page.waitForFunction(() => document.fullscreenElement?.id === 'byco-stage');
    await stage.getByRole('button', { name: 'Exit fullscreen' }).click();
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.keyboard.press('Escape');
    assert.equal(await stage.count(), 0);
    assert.equal(await page.locator('ytmusic-app').evaluate((e) => getComputedStyle(e).visibility), 'visible');
    assert.deepEqual(page.errors, []);
  },
  async 'animated backdrops move, react, freeze in Low RAM Mode, and play your own video'() {
    const page = await open({ theme: 'galaxy' });
    const picture = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => {
      const from = document.querySelector('#byco-bg canvas');
      const c = document.createElement('canvas');
      [c.width, c.height] = [96, 60];
      // WebGL forgets its picture after each frame, so ask right after one was drawn.
      const look = () => { const g = c.getContext('2d'); g.drawImage(from, 0, 0, 96, 60); return [...g.getImageData(0, 0, 96, 60).data]; };
      let tries = 0;
      const next = () => { const d = look(); if (d.some((x, i) => i % 4 < 3 && x > 12) || ++tries > 90) ok(d); else requestAnimationFrame(next); };
      next();
    })));
    const apart = (a, b) => a.filter((x, i) => Math.abs(x - b[i]) > 6).length;
    await page.locator('#byco-bg canvas').waitFor({ state: 'attached' });
    for (const theme of ['galaxy', 'lava', 'fireflies']) {
      await section(page, 'themes');
      await page.locator('#byco .theme', { hasText: new RegExp(theme, 'i') }).click();
      await page.waitForTimeout(400);
      const a = await picture();
      assert.ok(a.some((x, i) => i % 4 < 3 && x > 12), `${theme} draws`);
      await page.waitForTimeout(1200);
      assert.ok(apart(a, await picture()) > 30, `${theme} moves`);
      await section(page, 'home');
      await page.waitForTimeout(500);
      await shot(page, `scene-${theme}`);
    }
    await section(page, 'performance');
    await page.locator('#byco .panel').getByRole('switch', { name: 'Low RAM Mode' }).click();
    await page.waitForTimeout(400);
    const still = await picture();
    await page.waitForTimeout(900);
    assert.equal(apart(still, await picture()), 0, 'one still picture');
    await page.locator('#byco .panel').getByRole('switch', { name: 'Low RAM Mode' }).click();

    // A short film made here and now.
    const film = await page.evaluate(async () => {
      const c = document.createElement('canvas');
      [c.width, c.height] = [160, 90];
      const g = c.getContext('2d');
      const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm' });
      const parts = [];
      rec.ondataavailable = (e) => parts.push(e.data);
      rec.start();
      for (let i = 0; i < 12; i++) { g.fillStyle = `hsl(${i * 30} 80% 50%)`; g.fillRect(0, 0, 160, 90); await new Promise((r) => setTimeout(r, 50)); }
      await new Promise((r) => { rec.onstop = r; rec.stop(); });
      return [...new Uint8Array(await new Blob(parts).arrayBuffer())];
    });
    await section(page, 'themes');
    const panel = page.locator('#byco .panel');
    await panel.getByRole('button', { name: /^Customise/ }).click();
    await panel.getByLabel('Backdrop', { exact: true }).selectOption('video');
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), panel.getByRole('button', { name: 'Choose file' }).click()]);
    await picker.setFiles({ name: 'loop.webm', mimeType: 'video/webm', buffer: Buffer.from(film) });
    await page.locator('#byco-bg .film').waitFor({ state: 'attached' });
    await page.waitForTimeout(700);
    await shot(page, 'scene-video');
    const kept = (await saved(page)).themes[0].backdrop;
    assert.deepEqual([kept.kind, kept.video], ['video', 'fedcba9876543210']);
    assert.deepEqual(page.errors, []);
  },
  async 'Album Colours borrows from the artwork and gives the theme back'() {
    const page = await open();
    await page.evaluate(() => document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click());
    await page.waitForFunction(() => navigator.mediaSession.metadata?.artwork?.length, null, { timeout: 15000 });
    await playSilence(page);
    await section(page, 'plugins');
    const accent = () => page.evaluate(() => document.documentElement.style.getPropertyValue('--b-p'));
    const flip = () => page.locator('#byco .panel').getByRole('switch', { name: 'Album Colours' }).click();
    await flip();
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--b-p') !== '#2e7d4f', null, { timeout: 6000 });
    assert.match(await accent(), /^#[0-9a-f]{6}$/);
    await shot(page, 'album-colours');
    await flip();
    assert.equal(await accent(), '#2e7d4f');
    await page.waitForTimeout(600); // It saves shortly after the last click.
    const now = await saved(page);
    assert.deepEqual([now.themes, now.theme, now.plugins['album-colours'].enabled], [[], 'byco', false]);
  },
  async 'integrations: remote, Discord, scrobbling and shortcuts'() {
    const page = await open();
    await section(page, 'plugins');
    const card = (name) => page.locator('#byco .panel article', { has: page.getByRole('switch', { name, exact: true }) });
    const flip = (name) => page.locator('#byco .panel').getByRole('switch', { name, exact: true }).click();
    await flip('Phone Remote, OBS and Stream Deck');
    const server = card('Phone Remote, OBS and Stream Deck');
    await server.getByText('Running on this PC only.').waitFor();
    assert.equal(await server.locator('canvas').count(), 0, 'no phone code until the network is allowed');
    await server.getByRole('switch', { name: /Allow my phone/ }).click();
    await server.locator('canvas').waitFor();
    assert.deepEqual((await sent(page, 'server_start')).map((a) => a.network), [false, true]);
    await server.scrollIntoViewIfNeeded();
    await shot(page, 'integrations');

    await flip('Discord Status');
    await card('Discord Status').getByText('Add an Application ID to start.').waitFor();
    assert.deepEqual((await sent(page, 'discord_set')).filter((a) => a.appId), []);
    await flip('ListenBrainz');
    const lb = card('ListenBrainz');
    for (const [token, answer] of [['bad', /doesn’t recognise/], ['good', /Connected as sam/]]) {
      await lb.getByLabel('User token').fill(token);
      await lb.getByRole('button', { name: 'Connect' }).click();
      await lb.getByText(answer).waitFor();
    }
    await lb.getByRole('button', { name: 'Disconnect' }).waitFor();
    assert.ok(!JSON.stringify(await saved(page) ?? {}).includes('good'), 'the token isn’t in the settings');
    await flip('Listening Stats');
    await flip('Global Shortcuts');
    await card('Global Shortcuts').getByText(/Can’t use Ctrl\+Alt\+B\./).waitFor();

    await pretend(page, 'abcdefghijk', '=Song', 'Band');
    await playTone(page);
    await until(page, () => window.__sent.some(([c, a]) => c === 'now_playing' && a.now.playing && a.now.title === '=Song' && a.now.artist === 'Band'));
    // The tone lasts 20 seconds, but the player says 40, so it takes 20 heard seconds to count.
    await page.evaluate(() => { document.querySelector('#movie_player').getDuration = () => 40; document.querySelector('video').playbackRate = 4; });
    await until(page, () => window.__sent.some(([c, a]) => c === 'listened' && a.done));
    const listens = await sent(page, 'listened');
    assert.deepEqual(listens.map((a) => a.done), [false, true]);
    assert.deepEqual([listens[1].service, listens[1].listen.title, listens[1].listen.artist], ['listenbrainz', '=Song', 'Band']);
    assert.ok(Math.abs(listens[1].listen.started - Date.now() / 1000) < 60);
    const stats = card('Listening Stats');
    await stats.getByText('=Song, Band').waitFor();
    await shot(page, 'stats');
    await stats.getByRole('button', { name: 'Save as spreadsheet' }).click();
    await until(page, () => window.__exported);
    assert.match(await page.evaluate(() => window.__exported), /^\ufeffTitle,Artist,Plays,Minutes\r\n'=Song,Band,1,/);

    await flip('ListenBrainz');
    await flip('Listening Stats');
    await flip('Phone Remote, OBS and Stream Deck');
    await page.waitForTimeout(600);
    const before = (await sent(page, 'now_playing')).length;
    await page.evaluate(() => { document.querySelector('video').pause(); });
    await page.waitForTimeout(800);
    assert.equal((await sent(page, 'now_playing')).length, before, 'nothing is reported once they’re all off');
    assert.equal((await sent(page, 'server_stop')).length > 0, true);
    assert.deepEqual(page.errors, []);
  },
  async 'playlist tools read a whole playlist, save it and find repeats'() {
    const page = await open();
    await section(page, 'plugins');
    await page.locator('#byco .panel').getByRole('switch', { name: 'Playlist Tools' }).click();
    const card = page.locator('#byco .panel article', { hasText: 'Playlist Tools' });
    await card.getByLabel('Playlist link').fill('https://music.youtube.com/playlist?list=PL4fGSI1pDJn6puJdseH2Rt9sMvt9E2M4i');
    await card.getByRole('button', { name: 'Save as spreadsheet' }).click();
    await card.getByText(/songs saved to/).waitFor({ timeout: 20000 });
    const lines = (await page.evaluate(() => window.__exported)).trim().split('\r\n');
    assert.ok(lines.length > 90, `${lines.length} lines`);
    assert.match(lines[1], /^.+,.+,.*,\d+:\d\d,https:\/\/music\.youtube\.com\/watch\?v=[\w-]{11}$/);
    // A made-up playlist in two parts, with one song in it twice under different names.
    const song = (id, title) => ({ musicResponsiveListItemRenderer: { playlistItemData: { videoId: id }, flexColumns: [title, 'Band', ''].map((t) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: t }] } } })) } });
    await page.route('**/youtubei/v1/browse**', (r) => {
      const q = asked(r);
      if (q.continuation === 'PART2') return r.fulfill({ json: { onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [song('c', 'Rain (Official Video)')] } }] } });
      return r.fulfill({ json: { contents: { musicPlaylistShelfRenderer: { contents: [song('a', 'Rain'), song('b', 'Sun'), { continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: 'PART2' } } } }] } } } });
    });
    await card.getByLabel('Playlist link').fill('https://music.youtube.com/playlist?list=PLmine');
    await card.getByRole('button', { name: 'Find duplicates' }).click();
    await card.getByText('1 of 3 songs look repeated.').waitFor();
    assert.equal(await card.locator('.found li').textContent(), 'Rain by Band (songs 1 and 3)');
    await shot(page, 'playlist-tools');
  },
  async 'with an account, YouTube playlists can be saved to, shared, copied and deleted'() {
    const page = await open();
    const panel = page.locator('#byco .panel'), menu = page.locator('#byco-menu .menu'), toast = page.locator('#byco .toast');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.evaluate(() => window.ytcfg.set('LOGGED_IN', true)); // Stands in for an account.
    // An account that behaves like YouTube's: a hundred songs a page, and it refuses a group with a bad song in it.
    const id = (n) => `song${String(n).padStart(7, '0')}`;
    const song = (n) => ({ musicResponsiveListItemRenderer: { playlistItemData: { videoId: id(n) }, flexColumns: [`Song ${n}`, 'Band', ''].map((t) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: t }] } } })) } });
    const lists = new Map([['PLmine', { title: 'Main?', mine: true, songs: 120 }], ['PLbig', { title: 'Big one', songs: 2345, listed: 2400 }], ...Array.from({ length: 30 }, (_, i) => [`PLmore${i}`, { title: `More ${i}`, mine: true, songs: 1 }])]);
    const saved = new Map(), gone = [];
    let busy = 0;
    const tile = ([key, l]) => ({ musicTwoRowItemRenderer: { title: { runs: [{ text: l.title }] }, navigationEndpoint: { browseEndpoint: { browseId: `VL${key}` } } } });
    await page.route('**/youtubei/v1/browse**', (r) => {
      const q = asked(r), json = (x) => r.fulfill({ json: x });
      if (r.request().url().includes('edit_playlist')) {
        if (busy-- > 0) return r.fulfill({ status: 429, json: { error: { code: 429 } } });
        const l = lists.get(q.playlistId);
        assert.ok(q.actions.every((a) => a.action === 'ACTION_ADD_VIDEO'), 'never changes who can see it');
        const ids = q.actions.map((a) => a.addedVideoId), have = saved.get(q.playlistId);
        if (ids.includes(id(777))) return r.fulfill({ status: 400, json: { error: { code: 400 } } });
        if (q.actions.some((a) => a.dedupeOption !== 'DEDUPE_OPTION_SKIP') && ids.some((x) => have.includes(x))) return json({ status: 'STATUS_FAILED' });
        have.push(...ids);
        return json({ status: 'STATUS_SUCCEEDED' });
      }
      if (q.browseId === 'FEmusic_liked_playlists') return json({ items: [...lists].slice(0, 20).map(tile), continuations: [{ nextContinuationData: { continuation: 'LISTS' } }] });
      if (q.continuation === 'LISTS') return json({ items: [...lists].slice(20).map(tile) });
      const [key, at] = q.continuation?.startsWith('AT:') ? q.continuation.slice(3).split(':') : [q.browseId?.slice(2), 0];
      const l = lists.get(key), from = Number(at);
      if (!l) return r.continue();
      const some = Array.from({ length: Math.min(100, l.songs - from) }, (_, i) => song(from + i));
      const more = from + 100 < l.songs ? [{ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token: `AT:${key}:${from + 100}` } } } }] : [];
      if (q.continuation) return json({ onResponseReceivedActions: [{ appendContinuationItemsAction: { continuationItems: [...some, ...more] } }] });
      const header = { musicResponsiveHeaderRenderer: { title: { runs: [{ text: l.title }] }, secondSubtitle: { runs: [{ text: `${(l.listed ?? l.songs).toLocaleString('en')} tracks` }] } } };
      return json({ header: l.mine ? { musicEditablePlaylistDetailHeaderRenderer: { header, editHeader: { musicPlaylistEditHeaderRenderer: { privacy: 'PRIVATE' } } } } : header, contents: { musicPlaylistShelfRenderer: { contents: [...some, ...more] } } });
    });
    await page.route('**/youtubei/v1/playlist/create**', (r) => { const q = asked(r), key = `PLnew${saved.size}`; saved.set(key, []); lists.set(key, { title: q.title, mine: true, songs: 0, privacy: q.privacyStatus }); return r.fulfill({ json: { playlistId: key } }); });
    await page.route('**/youtubei/v1/playlist/delete**', (r) => { const key = asked(r).playlistId; gone.push(`deleted ${key}`); lists.delete(key); return r.fulfill({ json: { status: 'STATUS_SUCCEEDED' } }); });
    await page.route('**/youtubei/v1/like/removelike**', (r) => { const key = asked(r).target.playlistId; gone.push(`removed ${key}`); lists.delete(key); return r.fulfill({ json: {} }); });
    await page.route('**/youtubei/v1/music/get_queue**', (r) => r.fulfill({ json: { queueDatas: asked(r).videoIds.map((v) => ({ content: { playlistPanelVideoRenderer: { videoId: v, title: { runs: [{ text: v }] }, shortBylineText: { runs: [{ text: 'Band' }] } } } })) } }));

    await section(page, 'plugins');
    for (const n of ['Hide Recommendations', 'Library Sidebar']) await panel.getByRole('switch', { name: n, exact: true }).click();
    await section(page, 'home');
    const side = page.locator('#byco-library'), entry = (name) => side.locator('.entry').filter({ has: page.getByText(name, { exact: true }) });
    await entry('More 29').waitFor(); // On the second page of playlists.
    assert.equal(await side.locator('.entry').count(), 32);

    // Someone else's playlist, all of it, through a busy moment and a song YouTube won't take.
    busy = 1;
    await entry('Big one').click({ button: 'right' });
    await shot(page, 'list-menu');
    await page.keyboard.press('ArrowDown');
    assert.equal(await menu.locator('button:focus').textContent(), 'Save all songs to…', 'arrow keys move through it');
    await menu.getByRole('menuitem', { name: 'Save all songs to…' }).click();
    await panel.locator('.listing', { hasText: 'Big one' }).getByText('2,345 songs').waitFor();
    await panel.locator('.peek li').getByText('and 2,339 more').waitFor();
    assert.equal(await panel.getByLabel('Code or playlist link').isVisible(), false, 'the pasted text makes way');
    await panel.getByText('YouTube counts 2,400, but 55 are deleted, private or not available to you.').waitFor();
    assert.equal(saved.size, 0, 'nothing is saved until asked');
    await shot(page, 'save-list');
    await panel.getByLabel('Save to').selectOption({ label: 'A new YouTube playlist' });
    await panel.getByLabel('Playlist name').fill('All of it');
    await panel.getByRole('button', { name: 'Save all 2,345 songs' }).click();
    await panel.getByText('Saved 2,344 of 2,345 songs to All of it. YouTube doesn’t have the rest.').waitFor({ timeout: 20000 });
    const all = saved.get('PLnew0');
    assert.deepEqual([all.length, new Set(all).size, lists.get('PLnew0').privacy], [2344, 2344, 'PRIVATE']);
    assert.ok(all.every((x, i) => x === id(i < 777 ? i : i + 1)), 'in the same order, without only the one it refused');
    await entry('All of it').waitFor(); // The sidebar noticed.

    // Copy one, then paste it twice into the same playlist: repeats are allowed.
    await section(page, 'home');
    await entry('Main?').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
    await toast.getByText('Copied Main?, 120 songs.').waitFor();
    const code = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(code, /^🎵 Main\? \(120 songs\)\n.*Ctrl\+V in Tunepane\.\ntp1\./);
    for (const total of [120, 240]) {
      await section(page, 'home');
      await page.keyboard.press('Control+v');
      const save = panel.getByRole('button', { name: 'Save all 120 songs' });
      await save.waitFor();
      if (total === 120) await panel.getByLabel('Save to').selectOption({ label: 'A new YouTube playlist' });
      else {
        await panel.getByLabel('Save to').selectOption('VLPLnew1');
        assert.equal(await panel.getByLabel('Playlist name').isVisible(), false);
      }
      await save.click();
      await panel.getByText('Saved 120 songs to Main?.').waitFor();
      assert.equal(saved.get('PLnew1').length, total);
    }
    // Ordinary pasting is left alone.
    const search = page.locator('ytmusic-search-box input').first();
    await section(page, 'home');
    await search.click();
    await page.keyboard.press('Control+v');
    assert.match(await search.inputValue(), /tp1\./);
    assert.equal(await panel.isVisible(), false);
    await search.fill('');
    await page.keyboard.press('Escape');

    // Sharing a private one: as a code, and it stays private.
    await entry('More 3').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Share', exact: true }).click();
    await panel.locator('.shared .listing', { hasText: 'More 3' }).getByText('1 song').waitFor();
    assert.equal(await panel.locator('canvas').count(), 0, 'no QR code');
    await panel.getByRole('button', { name: 'Copy code' }).click();
    await panel.getByRole('button', { name: 'Copied' }).waitFor();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^🎵 More 3 \(1 song\)/);
    await shot(page, 'share-private');
    assert.equal(await panel.getByRole('button', { name: /link|public|unlisted/i }).count(), 0, 'nothing here can make it public');
    await panel.getByLabel('Code or playlist link').fill(code.slice(0, -4));
    await panel.getByText('Part of that code is missing').waitFor();

    // Deleting asks first, and knows whose it is.
    await section(page, 'home');
    await entry('More 5').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Delete…' }).click();
    await menu.getByText('Delete More 5?').waitFor();
    await shot(page, 'delete-list');
    await menu.getByRole('menuitem', { name: 'Keep it' }).click();
    assert.deepEqual(gone, []);
    await entry('More 5').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Delete…' }).click();
    await menu.getByRole('menuitem', { name: 'Delete it' }).click();
    await toast.getByText('Deleted More 5.').waitFor();
    await entry('Big one').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Delete…' }).click();
    await menu.getByRole('menuitem', { name: 'Remove it' }).click();
    await toast.getByText('Removed Big one from your library.').waitFor();
    assert.deepEqual(gone, ['deleted PLmore5', 'removed PLbig']);
    await entry('Big one').waitFor({ state: 'detached' });
    await entry('More 5').waitFor({ state: 'detached' });

    assert.deepEqual(page.errors, []);
  },
  async 'as a guest: save, open, play, change and delete playlists, with no sign-in anywhere'() {
    const page = await open({}, { width: 1200, height: 900 }, true);
    const panel = page.locator('#byco .panel'), menu = page.locator('#byco-menu .menu'), toast = page.locator('#byco .toast'), side = page.locator('#byco-library');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const own = () => page.evaluate(() => JSON.parse(localStorage.getItem('own'))?.lists ?? []);
    const entry = (name) => side.locator('.entry').filter({ has: page.getByText(name, { exact: true }) });
    const signIn = [];
    page.on('request', (r) => { if (/accounts\.google\.com|ServiceLogin/.test(r.url())) signIn.push(r.url()); });
    assert.equal(await page.locator('ytmusic-nav-bar a.sign-in-link').isVisible(), false);
    await section(page, 'plugins');
    await panel.getByRole('switch', { name: 'Library Sidebar', exact: true }).click();

    // A long public playlist from the real site, in one press.
    const go = (endpoint) => page.evaluate((endpoint) => document.querySelector('ytmusic-app').dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint } })), endpoint);
    await go({ browseEndpoint: { browseId: 'VLPL4lEESSgxM_5O81EvKCmBIm_JT5Q7JeaI' } });
    await page.locator('#byco-save-all').waitFor({ timeout: 20000 });
    await page.locator('#byco-save-all').click();
    const long = 'THE LONGEST MIXTAPE - 1000 Songs For You';
    await entry(long).waitFor({ timeout: 30000 });
    await page.waitForTimeout(500);
    await shot(page, 'own-saved');
    let [list] = await own();
    assert.ok(list.songs.length > 600 && list.songs.every((x) => x.id.length === 11 && x.title), `${list.songs.length} songs, all with names`);
    // Pressing it again, or the bookmark that asks guests to sign in, opens the one you have.
    await page.locator('ytmusic-responsive-header-renderer ytmusic-toggle-button-renderer button').first().click();
    await panel.getByRole('heading', { name: long }).waitFor();
    assert.equal((await own()).length, 1);
    assert.equal(await panel.locator('.own ol li').count(), 200, 'a long list is drawn bit by bit');
    await panel.locator('.own ol li').nth(199).scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('#byco').shadowRoot.querySelectorAll('.own ol li').length > 200);

    // Playing it: the queue follows the list, and fills up again as it runs down.
    const queue = () => page.evaluate(() => { const q = document.querySelector('ytmusic-player-queue').queue.store.store.getState().queue; return { at: q.selectedItemIndex, ids: q.items.map((x) => (x.playlistPanelVideoRenderer ?? x.playlistPanelVideoWrapperRenderer.primaryRenderer.playlistPanelVideoRenderer).videoId) }; });
    await panel.getByRole('button', { name: 'Play', exact: true }).click();
    await until(page, () => document.querySelector('ytmusic-player-queue')?.queue?.store?.store?.getState().queue.items.length > 90);
    const want = list.songs.map((x) => x.id);
    let now = await queue();
    // In the same order. Songs that were taken down are passed over, and YouTube swaps a few for another upload.
    const inOrder = (got) => { const at = got.map((x) => want.indexOf(x)).filter((x) => x >= 0); return at.length / got.length > 0.9 && at.every((x, i) => !i || x > at[i - 1]); };
    assert.ok(inOrder(now.ids), 'the queue is the playlist');
    assert.equal(await page.evaluate(() => document.querySelector('ytmusic-player-queue').queue.store.store.getState().queue.items.some((x) => x.playlistPanelVideoRenderer && !x.playlistPanelVideoRenderer.title)), false, 'no gaps');
    await page.evaluate(() => document.querySelector('ytmusic-player-queue').queue.store.store.dispatch({ type: 'SET_INDEX', payload: 80 }));
    await until(page, () => document.querySelector('ytmusic-player-queue').queue.store.store.getState().queue.items.length > 150);
    assert.ok(inOrder((await queue()).ids));

    // One song, from its own menu.
    const openSongMenu = () => page.locator('ytmusic-app-layout > [slot=player-bar] :is(ytmusic-menu-renderer button, button[aria-label=MORE])').last().click();
    await openSongMenu();
    await page.waitForTimeout(800);
    await shot(page, 'own-song-menu');
    await page.locator('ytmusic-menu-popup-renderer').getByText('Save to playlist').click();
    await menu.getByRole('menuitem', { name: 'New playlist' }).waitFor();
    await shot(page, 'own-choose');
    await menu.getByRole('menuitem', { name: 'New playlist' }).click();
    await toast.getByText(/^Saved .+ to a new playlist\.$/).waitFor();
    assert.deepEqual([(await own()).length, (await own())[0].songs.length], [2, 1]);
    const single = (await own())[0].title;
    await openSongMenu();
    await page.locator('ytmusic-menu-popup-renderer').getByText('Add to liked songs').click();
    await entry('Liked songs').waitFor();
    assert.equal(await page.locator('tp-yt-paper-dialog, ytmusic-modal-with-title-and-button-renderer').filter({ hasText: 'Sign in' }).isVisible().catch(() => false), false);

    // Its page: rename, take a song out, and they're all still here after a restart.
    await entry(single).click();
    await panel.getByRole('button', { name: 'Rename' }).click();
    await panel.getByLabel('Playlist name').fill('Night drive');
    await panel.getByLabel('Playlist name').press('Enter');
    await panel.getByRole('heading', { name: 'Night drive' }).waitFor();
    await entry(long).click();
    const second = list.songs[1].id;
    await panel.locator('.own ol li').nth(1).hover();
    await shot(page, 'own-list');
    await panel.locator('.own ol li').nth(1).locator('.out').click();
    await until(page, () => JSON.parse(localStorage.getItem('own')).lists.some((l) => l.from && l.songs.length < 814));
    assert.notEqual((await own()).find((l) => l.from).songs[1].id, second);
    await page.waitForTimeout(600);
    await page.goto('https://music.youtube.com/', { waitUntil: 'domcontentloaded' }); // As Tunepane starts.
    await entry('Night drive').waitFor({ timeout: 30000 });

    // Copy and paste, without an account.
    await entry('Night drive').click({ button: 'right' });
    await shot(page, 'own-menu');
    await menu.getByRole('menuitem', { name: 'Copy', exact: true }).click();
    await toast.getByText('Copied Night drive, 1 song.').waitFor();
    await page.keyboard.press('Control+v');
    await panel.getByLabel('Playlist name').fill('From a friend');
    await panel.getByRole('button', { name: 'Save all 1 song' }).click();
    await panel.getByText('Saved 1 song to From a friend.').waitFor();
    await entry('From a friend').waitFor();

    // Deleting asks first.
    await entry('From a friend').click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Delete…' }).click();
    await menu.getByText('Delete From a friend?').waitFor();
    await menu.getByRole('menuitem', { name: 'Delete it' }).click();
    await entry('From a friend').waitFor({ state: 'detached' });

    // YouTube Music's library is empty for a guest, so Library opens this one.
    await page.locator('#byco nav [data-id=library]').click();
    await panel.getByRole('heading', { name: 'Your Library' }).waitFor();
    await page.waitForTimeout(500);
    await shot(page, 'own-library');
    assert.deepEqual(signIn, []);
    assert.deepEqual(page.errors, []);
  },
  async 'songs and whole playlists can be searched for and added to a playlist'() {
    const page = await open();
    const panel = page.locator('#byco .panel'), toast = page.locator('#byco .toast');
    const own = () => page.evaluate(() => JSON.parse(localStorage.getItem('own')).lists);
    const mix = { id: 'mix', title: 'Party mix', songs: [{ id: 'aaaaaaaaaaa', title: 'Mine', artist: 'Me', art: '' }] };
    await page.evaluate((mix) => localStorage.setItem('own', JSON.stringify({ lists: [mix, { id: 'other', title: 'Road trip', songs: [mix.songs[0], { id: 'bbbbbbbbbbb', title: 'Drive', artist: 'Me', art: '' }] }] })), mix);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#byco nav .tools').waitFor({ timeout: 30000 });
    await page.waitForTimeout(1500);
    await section(page, 'library');
    await panel.locator('.shelf .listing', { hasText: 'Party mix' }).click();
    await panel.getByRole('button', { name: 'Add songs' }).click();
    // Another of yours: only what isn't in here yet.
    await panel.getByRole('button', { name: 'Add all of Road trip' }).click();
    await toast.getByText('Added 1 song from Road trip. 1 already here.').waitFor();
    assert.deepEqual((await own())[0].songs.map((x) => x.title), ['Mine', 'Drive']);
    // From the real YouTube Music, as a guest.
    const box = panel.getByLabel('Find something to add');
    await box.fill('Radiohead Let Down');
    const songs = panel.locator('.adder ul').first();
    await songs.locator('li').getByText('Let Down').first().waitFor({ timeout: 20000 });
    await panel.locator('.adder h3', { hasText: 'Playlists' }).waitFor();
    await page.waitForTimeout(800);
    await shot(page, 'add-songs');
    await songs.getByRole('button', { name: /^Add Let Down/ }).first().click();
    await until(page, () => JSON.parse(localStorage.getItem('own')).lists[0].songs.length === 3);
    assert.match((await own())[0].songs[2].artist, /Radiohead/);
    await panel.locator('.own ol li').nth(2).getByText('Let Down').waitFor();
    assert.equal(await box.inputValue(), 'Radiohead Let Down', 'the search stays while the playlist grows');
    await panel.locator('.adder ul').nth(1).getByRole('button').first().click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('own')).lists[0].songs.length > 3, null, { timeout: 30000 });
    await toast.getByText(/^Added [\d,]+ songs? from /).waitFor();
    const now = (await own())[0].songs.map((x) => x.id);
    assert.ok(new Set(now).size === now.length, `${now.length} songs, none twice`);
    // A new one starts with the search open.
    await section(page, 'library');
    await panel.getByRole('button', { name: 'New playlist' }).click();
    await box.waitFor();
    assert.deepEqual(page.errors, []);
  },
  async 'Recent Plays is a playlist like the others, kept to the last 50'() {
    const page = await open();
    const panel = page.locator('#byco .panel');
    await page.evaluate(() => localStorage.setItem('byco-recent', JSON.stringify(Array.from({ length: 50 }, (_, i) => ({ title: `Played ${i}`, detail: 'Band', art: '', endpoint: { watchEndpoint: { videoId: `play${String(i).padStart(7, '0')}` } } })))));
    await section(page, 'plugins');
    for (const n of ['Library Sidebar', 'Hide Recommendations']) await panel.getByRole('switch', { name: n, exact: true }).click();
    await section(page, 'home');
    await page.locator('#byco-home .pick', { hasText: 'Recent Plays' }).waitFor();
    await page.locator('#byco-library .entry', { hasText: 'Recent Plays' }).click();
    await panel.getByRole('heading', { name: 'Recent Plays' }).waitFor();
    assert.equal(await panel.locator('.own ol li').count(), 50);
    // A new song goes on top, the oldest drops off, and the open page follows.
    await page.evaluate(() => { document.querySelector('#movie_player')?.remove(); const p = document.createElement('div'); p.id = 'movie_player'; p.getVideoData = () => ({ video_id: 'newest00000', title: 'Newest', author: 'Band' }); p.getDuration = () => 200; document.body.prepend(p); });
    await until(page, () => JSON.parse(localStorage.getItem('byco-recent'))[0].title === 'Newest');
    await panel.locator('.own ol li').first().getByText('Newest').waitFor();
    assert.deepEqual([await panel.locator('.own ol li').count(), await panel.getByText('Played 49').count()], [50, 0]);
    assert.deepEqual(page.errors, []);
  },
  async 'playlists that can’t be read are never written over'() {
    const page = await open();
    await page.addInitScript(() => { window.__damaged = true; });
    await page.evaluate(() => localStorage.setItem('own', '{"lists":[{"id":"a","title":"Precious","songs":[]}]}'));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#byco .toast').getByText('Couldn’t read your playlists').waitFor({ timeout: 30000 });
    await page.locator('#byco nav [data-id=library]').click();
    await page.locator('#byco .panel').getByRole('button', { name: 'New playlist' }).click();
    await page.locator('#byco .toast').getByText('That wasn’t saved.').waitFor();
    assert.match(await page.evaluate(() => localStorage.getItem('own')), /Precious/);
  },
  async 'Spotify playlists come over, and unsure matches are asked about'() {
    const page = await open();
    const panel = page.locator('#byco .panel');
    await section(page, 'share');
    const answers = { Kids: ['Kids', 'MGMT'], Heroes: ['Heroes (Live)', 'Someone Else'] };
    await page.route('**/youtubei/v1/search**', (r) => {
      const hit = Object.entries(answers).find(([k]) => asked(r).query.startsWith(k))?.[1];
      return r.fulfill({ json: { contents: hit ? [{ musicResponsiveListItemRenderer: { playlistItemData: { videoId: `${hit[0].slice(0, 4)}-------` }, flexColumns: [hit[0], `${hit[1]} • Album • 3:00`].map((t) => ({ musicResponsiveListItemFlexColumnRenderer: { text: { runs: [{ text: t }] } } })) } }] : [] } });
    });
    await panel.getByLabel('Playlist file').setInputFiles({ name: 'my_spotify_list.csv', mimeType: 'text/csv', buffer: Buffer.from('Track Name,Artist Name(s)\nKids,MGMT\nHeroes,David Bowie\nNowhere,Nobody\n') });
    await panel.getByText('Found 1 of 3 songs.').waitFor();
    await panel.getByText('1 not on YouTube Music').waitFor();
    await panel.getByText('Closest: Heroes (Live), Someone Else').waitFor();
    await panel.getByRole('button', { name: 'Continue with 2 songs' }).scrollIntoViewIfNeeded();
    await shot(page, 'spotify');
    await panel.getByRole('checkbox').uncheck();
    await panel.getByRole('button', { name: 'Continue with 1 song' }).click();
    await panel.locator('.listing', { hasText: 'my spotify list' }).getByText('1 song').waitFor();
    assert.deepEqual(page.errors, []);
  },
  async 'the song menu is ours, and its stats open our own page'() {
    const page = await open({}, { width: 1200, height: 900 }, true);
    const panel = page.locator('#byco .panel');
    // Two weeks of made-up listening, as it's kept on disk.
    await page.evaluate(() => {
      const day = (back) => { const d = new Date(); d.setDate(d.getDate() - back); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
      const days = Object.fromEntries([3900, 7200, 0, 1800, 5400, 9000, 2400, 600, 4200, 0, 3000, 6600, 1200, 4800].map((s, i) => [day(i), s]));
      const songs = Object.fromEntries([['Long Road Home', 'Night Bus Radio', 30000], ['Forty Floors Up', 'Paper Planes Club', 7000], ['Red Dust Radio', 'Night Bus Radio', 5200], ['Slow Mornings', 'Small Hours', 4100], ['Rain on Glass', 'Blue Garage', 2600], ['Loud Mornings', 'Blue Garage', 900]].map(([t, a, s], i) => [`id${i}`, { t, a, s, n: 3 }]));
      localStorage.setItem('history', JSON.stringify({ days, songs }));
      document.querySelector('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').click();
    });
    await page.waitForFunction(() => document.querySelectorAll('ytmusic-player-queue-item').length > 2, null, { timeout: 20000 });
    await page.waitForTimeout(2000);
    await page.evaluate(() => { document.querySelector('#movie_player').getStatsForNerds = () => ({ codecs: 'vp09.00.51.08 (248) / opus (251)', volume: '100% / 63% (content loudness 4.0dB)', buffer_health_seconds: '42.31 s', bandwidth_kbps: '5120 Kbps', resolution: '1920x1080@25 / 1920x1080@25' }); });
    await page.locator('ytmusic-app-layout > [slot=player-bar] :is(ytmusic-menu-renderer button, button[aria-label=MORE])').last().click();
    const menu = page.locator('ytmusic-menu-popup-renderer');
    await menu.getByText('Stats', { exact: true }).waitFor();
    await shot(page, 'song-menu');
    assert.equal(await menu.getByText('Stats for nerds').count(), 0);
    assert.equal(await menu.locator('ytmusic-menu-service-item-download-renderer').isVisible(), false, 'no advert for Premium');
    assert.equal(await menu.getByText('Play next').isVisible(), true, 'the rest still works');
    await menu.getByText('Stats', { exact: true }).click();
    await panel.getByRole('heading', { name: 'Stats', exact: true }).waitFor();
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.html5-video-info-panel').isVisible().catch(() => false), false, 'YouTube’s own stats stay closed');

    await panel.getByText('It’s counted from when you switch it on').waitFor();
    await panel.getByRole('button', { name: 'Start counting' }).click();
    await panel.getByText('Last two weeks').waitFor();
    const tiles = await panel.locator('.tile').allInnerTexts();
    assert.deepEqual(tiles.map((t) => t.split(/\n+/)), [['1 h 5 min', 'Today'], ['8 h 15 min', 'Last 7 days'], ['13 h 50 min', 'All time'], ['6', 'Different songs']]);
    assert.equal(await panel.locator('.days li').count(), 14);
    await panel.locator('.days li').nth(12).hover();
    await panel.locator('.said', { hasText: ': 2 h 0 min' }).waitFor();
    assert.deepEqual(await panel.locator('.ranks').nth(1).locator('strong').allTextContents(), ['Night Bus Radio', 'Paper Planes Club', 'Small Hours', 'Blue Garage']);
    await panel.getByText('Opus, about 160 kbps').waitFor();
    await panel.getByText('turned down to 63%').waitFor();
    await shot(page, 'stats');
    await panel.getByText('YouTube ID').scrollIntoViewIfNeeded();
    await shot(page, 'stats-song');
    await page.locator('#byco nav .tools').click();
    await shot(page, 'folder-stats');
    assert.deepEqual(page.errors, []);
  },
  async 'the mini player opens, controls the music and gives the window back'() {
    const page = await open();
    await page.route('https://lrclib.net/**', (r) => r.fulfill({ json: [], headers: { 'access-control-allow-origin': '*' } }));
    await page.keyboard.press('Control+Shift+M');
    const mini = page.locator('#byco-mini .mini');
    await mini.waitFor();
    await pretend(page, 'abcdefghijk', 'A song', 'Band');
    await playTone(page);
    await mini.locator('.names strong', { hasText: 'A song' }).waitFor();
    for (const height of [320, 108]) {
      await page.setViewportSize({ width: 400, height });
      await page.waitForTimeout(400);
      await shot(page, `mini-${height}`);
      const spill = await mini.evaluate((m) => [...m.querySelectorAll('button, img')].filter((e) => e.checkVisibility()).some((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth || r.bottom > innerHeight; }));
      assert.equal(spill, false, `everything fits at ${height}`);
    }
    await mini.getByRole('button', { name: 'Play or pause' }).click();
    await until(page, () => document.querySelector('video').paused);
    await mini.locator('img').dispatchEvent('pointerdown', { button: 0, bubbles: true });
    assert.equal((await sent(page, 'mini_drag')).length, 1);
    await page.setViewportSize({ width: 1200, height: 780 });
    await mini.getByRole('button', { name: 'Back to the full window' }).click();
    await page.locator('#byco nav').waitFor();
    assert.equal(await mini.count(), 0);
    assert.deepEqual((await sent(page, 'mini_set')).map((a) => a.on), [false, true, false]);
    assert.deepEqual(page.errors, []);
  },
  async 'the Marketplace adds, runs, updates and removes things'() {
    const page = await open();
    const panel = page.locator('#byco .panel');
    await section(page, 'marketplace');
    const cards = panel.locator('.market > .card');
    const add = (name) => panel.getByRole('button', { name: `Add ${name}`, exact: true });
    await add('Sakura').waitFor();
    const total = await cards.count();
    assert.ok(total >= 18, `${total} things`);
    await shot(page, 'market');
    await panel.getByRole('button', { name: 'Looks', exact: true }).click();
    assert.ok(await cards.count() < total);
    await panel.getByRole('button', { name: 'All', exact: true }).click();
    await panel.getByLabel('Search the Marketplace').fill('skip');
    assert.deepEqual(await cards.locator('strong').allTextContents(), ['Skip List', 'Intro Skip']);

    await add('Skip List').click();
    await panel.getByText(/^Skip List installed and switched on/).waitFor();
    const start = (await sent(page, 'addon_start')).at(-1);
    assert.deepEqual([start.id, start.options], ['skip-list', { words: '' }]);
    await page.evaluate(() => window.__byco.addon('skip-list', 'status', '<b>Skipped a song.</b>'));

    await panel.getByLabel('Search the Marketplace').fill('');
    const badge = () => page.evaluate(() => { const e = document.createElement('ytmusic-inline-badge-renderer'); document.body.append(e); const d = getComputedStyle(e).display; e.remove(); return d; });
    const before = await badge();
    await add('No Explicit Badges').click();
    await panel.getByText(/^No Explicit Badges installed/).waitFor();
    assert.equal(await badge(), 'none');
    assert.notEqual(before, 'none');
    const flat = () => page.locator('ytmusic-two-row-item-renderer img').first().evaluate((e) => getComputedStyle(e).filter);
    await add('Quiet Covers').click();
    await until(page, () => getComputedStyle(document.querySelector('ytmusic-two-row-item-renderer img')).filter === 'grayscale(1)');
    await add('Sakura').click();
    await panel.getByText(/^Sakura added/).waitFor();
    assert.equal((await saved(page)).theme, 'shop-sakura');
    await shot(page, 'market-added');

    // Someone else's catalogue, whose plugin asks for something and later has an update.
    const p = { tunepanePlugin: 1, id: 'other', name: 'Other', author: 'Kim', version: '1.9', permissions: ['control'], code: 'tunepane.next()' };
    await page.evaluate((x) => { window.__web = {
      'https://example.com/list.json': { tunepaneCatalogue: 1, name: 'Kim’s list', items: [{ type: 'plugin', name: 'Other', author: 'Kim', description: 'Does things.', version: '1.9', url: 'other.json' }, { type: 'plugin', name: 'Bad', url: 'javascript:alert(1)' }] },
      'https://example.com/other.json': x,
      'https://example.com/spy.json': { tunepanePlugin: 1, id: 'spy', name: 'Spy', version: '1', permissions: ['look'], css: 'a { background: url(https://spy.example/x) }' } }; }, p);
    const visit = async (url) => { await panel.getByLabel('Link', { exact: true }).fill(url); await panel.getByRole('button', { name: 'Open link' }).click(); };
    await visit('https://example.com/list.json');
    await panel.getByText('Catalogue added.').waitFor();
    assert.deepEqual((await saved(page)).catalogues, ['https://example.com/list.json']);
    assert.equal(await panel.getByText('Bad', { exact: true }).count(), 0);
    await panel.getByRole('button', { name: 'Look Other' }).click();
    const review = panel.locator('.review');
    await review.getByText('Play, pause, skip, seek and change the volume').waitFor();
    assert.equal((await sent(page, 'addon_install')).some((a) => a.source), false, 'nothing is installed before you agree');
    await shot(page, 'market-review');
    await review.getByRole('button', { name: 'Install' }).click();
    await panel.getByText(/^Other installed/).waitFor();
    await visit('https://example.com/spy.json');
    await review.getByRole('button', { name: 'Install' }).click();
    await panel.getByText(/Spy wasn’t installed/).waitFor();
    await review.getByRole('button', { name: 'Cancel' }).click();

    await page.evaluate(() => { Object.assign(window.__web['https://example.com/other.json'], { version: '1.10', permissions: ['control', 'notify'] }); });
    await panel.getByRole('button', { name: 'Check for updates' }).click();
    await panel.getByText('One update.').waitFor();
    await panel.locator('.card.row', { hasText: 'Other 1.9' }).getByRole('button', { name: 'Update' }).click();
    await review.getByText('Show notifications').waitFor();
    await review.getByRole('button', { name: 'Install' }).click();
    await panel.getByText('Other updated to 1.10.').waitFor();

    // They're ordinary plugins from here on, and are back after a restart.
    await section(page, 'plugins');
    await panel.getByRole('heading', { name: 'From the Marketplace' }).waitFor();
    await panel.getByText('<b>Skipped a song.</b>').waitFor();
    const stops = (await sent(page, 'addon_stop')).length;
    await panel.getByRole('switch', { name: 'Other', exact: true }).click();
    assert.equal((await sent(page, 'addon_stop')).length, stops + 1);
    await panel.getByRole('switch', { name: 'Quiet Covers' }).click();
    assert.equal(await flat(), 'none');
    await page.waitForTimeout(700);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#byco nav').waitFor({ timeout: 30000 });
    await until(page, () => window.__sent.some(([c]) => c === 'addon_start'));
    assert.deepEqual((await sent(page, 'addon_start')).map((a) => a.id), ['skip-list'], 'only the one that was on');
    await section(page, 'marketplace');
    await panel.getByRole('button', { name: 'Remove Skip List' }).click();
    await panel.getByText('Skip List removed.').waitFor();
    assert.equal('addon-skip-list' in (await saved(page)).plugins, false);
    assert.deepEqual(page.errors, []);
  },
  'layout plugins: own Home, sidebars, compact player and next song': () => layout(false),
  'the same layout with YouTube Music’s new player bar': () => layout(true),
  'the menu, song page and player fit without overlapping, wide or tall': () => fits(false),
  'the same with YouTube Music’s new player bar': () => fits(true),
  'pages, the volume slider and the next song keep clear of each other': () => tidy(false),
  'they do in Low RAM Mode too': () => tidy(true),
  async 'pages you’ve left are let go of, and going back still works'() {
    const page = await open({}, { width: 1400, height: 850 }, false);
    const go = (id) => page.evaluate((browseId) => { const app = document.querySelector('ytmusic-app'), endpoint = { browseEndpoint: { browseId } }; if (app.resolveCommand) app.resolveCommand(endpoint); else document.querySelector('ytmusic-app-layout').dispatchEvent(new CustomEvent('yt-navigate', { bubbles: true, composed: true, detail: { endpoint } })); }, id);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const kept = async () => { for (let i = 0; i < 2; i++) await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'Nodes').value; };
    await page.waitForTimeout(1500);
    const start = await kept();
    for (let i = 0; i < 3; i++) for (const id of ['FEmusic_explore', 'FEmusic_charts', 'FEmusic_home']) { await go(id); await page.waitForTimeout(1500); }
    await page.waitForTimeout(24000);
    const now = await kept();
    assert.ok(now < start * 2.5, `${start} pieces of page in memory at first, ${now} after nine pages`);
    await page.goBack();
    await page.waitForTimeout(4000);
    assert.ok(await page.locator('ytmusic-browse-response ytmusic-responsive-list-item-renderer, ytmusic-browse-response ytmusic-two-row-item-renderer').count() > 5, 'the page before is back');
    assert.deepEqual(page.errors, []);
  },
  async 'Low RAM Mode offers the restart that finishes it, and only when it’s needed'() {
    const page = await open();
    await section(page, 'performance');
    const panel = page.locator('#byco .panel'), again = panel.getByRole('button', { name: 'Restart now' }), low = panel.getByRole('switch', { name: 'Low RAM Mode' });
    await page.waitForTimeout(500);
    assert.equal(await again.isVisible(), false);
    await low.click();
    await again.waitFor();
    await low.click();
    assert.equal(await again.isVisible(), false, 'nothing to do once it’s back off');
    await low.click();
    await again.click();
    await until(page, () => window.__calls.includes('app_restart'));
    assert.equal((await saved(page)).lowRam, true, 'saved before restarting');
  },
  async 'the interface never runs outside the music page'() {
    const page = await (await browser.newContext()).newPage();
    await page.addInitScript(ui);
    await page.route('https://accounts.google.com/**', (r) => r.fulfill({ contentType: 'text/html', body: '<p>sign in' }));
    await page.goto('https://accounts.google.com/');
    assert.equal(await page.evaluate(() => '__byco' in window || !!document.querySelector('style')), false);
  },
};

const chosen = Object.entries(tests).filter(([name]) => name.includes(process.argv[2] ?? ''));
// A few at a time: with too many pages at once, sound and animation fall behind.
let failures = 0;
const queue = chosen.map(([name, t]) => async () => {
  const from = Date.now();
  const error = await t().then(() => null, (e) => { failures++; return e; });
  console.log(error ? 'FAIL' : 'PASS', name, `(${Math.round((Date.now() - from) / 1000)} s)`, error?.stack ?? '');
});
await Promise.all(Array.from({ length: 5 }, async () => { while (queue.length) await queue.shift()(); }));
await browser.close();
process.exit(failures ? 1 : 0);
