// Drives the real Tunepane.exe on Windows: real WebView2, real Rust commands, live page.
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const EXE = `${process.env.LOCALAPPDATA}\\Tunepane\\Tunepane.exe`;
const SETTINGS = `${process.env.APPDATA}\\dev.byco.desktop\\settings.json`;
if (!process.env.CI) throw new Error('Runs only on a throwaway CI machine: it changes the registry and closes Tunepane.');
mkdirSync('shots', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = (kind, text) => console.log(`::${kind}::${text.replace(/\r?\n/g, ' ').slice(0, 900)}`);
const running = () => execSync('tasklist /FI "IMAGENAME eq Tunepane.exe" /NH').toString().split('Tunepane.exe').length - 1;

const powershell = (script) => execSync('powershell -NoProfile -Command -', { input: script }).toString();
async function diagnose() {
  const lines = powershell(`Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.CommandLine }`);
  console.log(`browser process: ${lines}`);
  console.log(`debugging port asked for: ${lines.includes('--remote-debugging-port=9333')}`);
  console.log(execSync('netstat -ano -p tcp | findstr LISTENING').toString());
  for (const path of ['version', 'list']) {
    const answer = await fetch(`http://127.0.0.1:9333/json/${path}`, { signal: AbortSignal.timeout(5000) }).then((r) => r.text(), (e) => `${e.message} ${e.cause?.code ?? ''}`);
    console.log(`/json/${path}: ${answer}`);
  }
  report('notice', `window title: ${powershell(`(Get-Process Tunepane -ErrorAction SilentlyContinue).MainWindowTitle`)}`);
  powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size)
$i.Save("$PWD\\shots\\desktop.png")`);
}

async function launch() {
  const app = spawn(EXE);
  app.on('exit', (code) => report('notice', `byco exited: ${code}`));
  let last;
  for (const end = Date.now() + 60000; Date.now() < end;) {
    try {
      const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
      const context = browser.contexts()[0];
      const page = context.pages()[0] ?? await context.waitForEvent('page');
      return { app, browser, context, page };
    } catch (e) { last = e; await sleep(500); }
  }
  await diagnose();
  throw new Error(`Could not connect to Tunepane: ${last?.message}`);
}
const nav = (page, id) => {
  const button = page.locator(`#byco [data-id=${id}]`);
  return ['home', 'explore', 'library', 'lyrics'].includes(id) ? button : { click: async (o) => { await page.locator('#byco nav .tools').click(o); await button.click(); } };
};
async function stop(b) {
  await b.browser.close().catch(() => {});
  // Reports an error if one of the processes had already closed, so check the result instead.
  try { execSync('taskkill /IM Tunepane.exe /T /F', { stdio: 'ignore' }); } catch { /* checked below */ }
  await sleep(1500);
  assert.equal(running(), 0, 'Tunepane has closed');
}
/** A small copy of a screenshot in the log, for reading the run without downloading it. */
function logShot(name) {
  const data = powershell(`Add-Type -AssemblyName System.Drawing
$a = [System.Drawing.Image]::FromFile("$PWD\\shots\\${name}.png")
$b = New-Object System.Drawing.Bitmap $a, 800, ([int](800 * $a.Height / $a.Width))
$m = New-Object System.IO.MemoryStream
$b.Save($m, [System.Drawing.Imaging.ImageFormat]::Jpeg)
[Convert]::ToBase64String($m.ToArray())`);
  console.log(`SHOT ${name} ${data.replace(/\s/g, '')}`);
}
let failed = false;
async function check(name, f, required = true) {
  try { report('notice', `PASS ${name}: ${(await f()) ?? ''}`); } catch (e) {
    if (required) failed = true;
    report(required ? 'error' : 'warning', `FAIL ${name}: ${e.message}`);
  }
}

// WebView2's own policy for extra arguments, so the shipped app needs no test switch.
// Only ever set this on a throwaway machine: it opens the session to other programs.
for (const root of ['HKLM', 'HKCU']) {
  execSync(`reg add "${root}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments" /v Tunepane.exe /t REG_SZ /d "--remote-debugging-port=9333 --autoplay-policy=no-user-gesture-required" /f`);
}

// What version 1.0 left behind for someone who picked teal.
mkdirSync(`${process.env.APPDATA}\\dev.byco.desktop`, { recursive: true });
writeFileSync(SETTINGS, '{"accent":"#0d9488","closeToTray":true}');

let b;
try { b = await launch(); } catch (e) { report('error', e.message); logShot('desktop'); process.exit(1); }
await check('starts with the menu', async () => {
  await nav(b.page, 'home').waitFor({ timeout: 60000 });
  await b.page.screenshot({ path: 'shots/home.png' });
  return b.page.url();
});
const settings = () => JSON.parse(readFileSync(SETTINGS, 'utf8'));
await check('settings from 1.0 are carried over', async () => {
  assert.equal(await b.page.evaluate(() => document.documentElement.style.getPropertyValue('--b-p')), '#0d9488');
});
await check('wallpaper and export use real files', async () => {
  await nav(b.page, 'themes').click();
  const done = await b.page.evaluate(async () => {
    const c = new OffscreenCanvas(64, 64);
    c.getContext('2d').fillRect(0, 0, 64, 64);
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer());
    const data = btoa(String.fromCharCode(...bytes));
    const { invoke } = window.__TAURI_INTERNALS__;
    const id = await invoke('wallpaper_save', { data });
    return { same: (await invoke('wallpaper_load', { id })) === data, id };
  });
  assert.ok(done.same);
  assert.ok(existsSync(`${process.env.APPDATA}\\dev.byco.desktop\\wallpapers\\${done.id}.jpg`));
  await b.page.getByRole('button', { name: 'Export theme' }).click();
  const text = await b.page.getByText(/^Saved to/).textContent();
  assert.ok(JSON.parse(readFileSync(text.replace('Saved to ', ''), 'utf8')).tunepaneTheme === 1);
  return text;
});
await check('video backdrops go to disk and back as plain bytes', async () => {
  const [id, back, refused] = await b.page.evaluate(async () => {
    const { invoke } = window.__TAURI_INTERNALS__;
    const film = new Uint8Array(3_000_000).map((_, i) => i * 7);
    film.set([0x1a, 0x45, 0xdf, 0xa3]);
    const saved = await invoke('video_save', film);
    const loaded = new Uint8Array(await invoke('video_load', { id: saved }));
    return [saved, loaded.length === film.length && loaded.every((x, i) => x === film[i]), await invoke('video_save', new Uint8Array([1, 2, 3])).catch(String)];
  });
  assert.ok(back, 'same bytes');
  assert.match(refused, /MP4/);
  assert.ok(existsSync(`${process.env.APPDATA}\\dev.byco.desktop\\wallpapers\\${id}.video`));
});
const invoke = (cmd, args) => b.page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [cmd, args]);
await check('the phone remote and OBS server answers, with its key only', async () => {
  const now = { id: 'abcdefghijk', title: 'Test song', artist: 'Band', playing: true, duration: 100, position: 5, volume: 50, at: Date.now() };
  const { port, key } = await invoke('server_start', { port: 26538, network: false });
  await invoke('now_playing', { now });
  const at = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(`${at}/api/now`)).status, 401);
  assert.equal((await (await fetch(`${at}/api/now?key=${key}`)).json()).title, 'Test song');
  assert.match(execSync('netstat -ano -p tcp').toString(), /127\.0\.0\.1:26538 .*LISTENING/);
  assert.doesNotMatch(execSync('netstat -ano -p tcp').toString(), /0\.0\.0\.0:26538/);
  for (const [path, width, height] of [['overlay', 600, 140], ['remote', 390, 780]]) {
    const p = await b.context.newPage().catch(() => null);
    if (!p) break;
    await p.setViewportSize({ width, height });
    await p.goto(`${at}/${path}?key=${key}`);
    await p.getByText('Test song').waitFor({ timeout: 8000 });
    await p.close();
  }
  // Kept by Windows, under the name the app had first, not in Tunepane's files.
  assert.match(execSync('cmdkey /list').toString(), /server-key\.Byco/);
  assert.ok(!readFileSync(SETTINGS, 'utf8').includes(key));
  await invoke('server_stop', { newKey: true });
  assert.doesNotMatch(execSync('cmdkey /list').toString(), /server-key\.Byco/);
  await assert.rejects(fetch(`${at}/api/now?key=${key}`));
});
await check('ListenBrainz and Last.fm are reached, and refuse wrong details', async () => {
  const said = [await invoke('listenbrainz_connect', { token: 'not-a-real-token' }).catch((e) => e.message), await invoke('lastfm_begin', { key: '0'.repeat(32), sharedSecret: '0'.repeat(32) }).catch((e) => e.message)];
  assert.match(said[0], /doesn’t recognise/);
  assert.match(said[1], /Last\.fm said: Invalid API key/);
  return said.join(' | ');
}, false);
await check('global shortcuts, notifications and Discord without Discord', async () => {
  assert.deepEqual(await invoke('shortcuts_set', { shortcuts: [{ keys: 'Ctrl+Alt+F9', action: 'show' }, { keys: 'nonsense', action: 'next' }, { keys: 'A', action: 'next' }] }), ['nonsense', 'A']);
  await invoke('shortcuts_set', { shortcuts: [] });
  await invoke('notify_song', { title: 'Test', artist: 'Band' });
  await invoke('discord_set', { appId: '123456789012345678' });
  await sleep(2500);
  assert.match(await invoke('discord_problem'), /isn’t running/);
  await invoke('discord_set', { appId: '' });
});
// Typed into PowerShell, blocks of several lines come out blank, so these go in whole.
const whole = (script) => execSync(`powershell -NoProfile -EncodedCommand ${Buffer.from(script, 'utf16le').toString('base64')}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
/** How much taller the window is than the page inside it, and whether it fits the screen. */
// Kept from the first look: once minimized, Windows lists a helper window of Tunepane's first.
let handle = 0;
const frame = () => {
  const [page, dpr] = [b.page, 'devicePixelRatio'];
  return page.evaluate((d) => [innerWidth, innerHeight, window[d]], dpr).then(([w, h, scale]) => {
    const out = whole(`Add-Type @'
using System; using System.Runtime.InteropServices;
public struct R { public int L, T, Rt, B; }
public class W { [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r); [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); }
'@
Add-Type -AssemblyName System.Windows.Forms
$h = [IntPtr]${handle}; if ($h -eq [IntPtr]::Zero) { $h = (Get-Process Tunepane | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).MainWindowHandle }
$r = New-Object R; [void][W]::GetWindowRect($h, [ref]$r); $a = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
"$($r.Rt - $r.L) $($r.B - $r.T) $([W]::IsZoomed($h)) $([W]::IsIconic($h)) $($a.Width) $($a.Height) $h"`).trim().split(/\s+/);
    assert.equal(out.length, 7, `measured: ${out}`);
    handle = +out[6];
    return { bar: out[1] - Math.round(h * scale), zoomed: out[2] === 'True', small: out[3] === 'True', page: [Math.round(w * scale), Math.round(h * scale)], work: [+out[4], +out[5]] };
  });
};
const desktop = (name) => powershell(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing
$b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
[System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0, 0, 0, 0, $i.Size)
$i.Save("$PWD\\shots\\${name}.png")`);
await check('no title bar: the app fills the window and its own buttons work', async () => {
  const button = (name) => b.page.locator('#byco-window').getByRole('button', { name }).click();
  const before = await frame();
  desktop('frame');
  assert.ok(before.bar < 20, `plain window: ${JSON.stringify(before)}`);
  await button('Maximize');
  await sleep(1200);
  const big = await frame();
  desktop('maximized');
  assert.ok(big.zoomed && big.page.every((n, i) => Math.abs(n - big.work[i]) <= 2), `maximized leaves the taskbar showing: ${JSON.stringify(big)}`);
  await button('Restore');
  await sleep(1200);
  const after = await frame();
  assert.deepEqual(after.page, before.page);
  await button('Minimize');
  await sleep(1200);
  const small = await frame();
  // Back first, so a failure here doesn't trip the checks that follow.
  for (let i = 0; i < 2; i++) { await invoke('window_act', { action: 'maximize' }); await sleep(800); }
  assert.ok(small.small, `minimized: ${JSON.stringify(small)}`);
  assert.deepEqual((await frame()).page, before.page, 'comes back the same size');
  return JSON.stringify([before, big]);
});
await check('Google’s sign-in gets the normal title bar, and the app loses it again', async () => {
  await b.page.goto('https://accounts.google.com/ServiceLogin', { waitUntil: 'domcontentloaded' });
  await sleep(1500);
  const there = await frame();
  desktop('google');
  await b.page.goto('https://music.youtube.com/', { waitUntil: 'domcontentloaded' });
  await nav(b.page, 'home').waitFor({ timeout: 60000 });
  await sleep(500);
  const back = await frame();
  assert.ok(there.bar >= 25 && back.bar < 20, JSON.stringify({ there, back }));
  return `${there.bar} px there, ${back.bar} px here`;
});
await check('the mini player shrinks the window, stays on top and gives it back', async () => {
  const size = () => b.page.evaluate(() => [innerWidth, innerHeight]);
  const before = await size();
  await b.page.evaluate(() => window.__byco.mini());
  await sleep(1500);
  const small = await size();
  await b.page.screenshot({ path: 'shots/mini.png' });
  await b.page.evaluate(() => window.__byco.mini());
  await sleep(1500);
  assert.ok(small[0] <= 420 && small[1] <= 340, `mini is ${small}`);
  assert.deepEqual(await size(), before);
  return `${before} to ${small} and back`;
});
await check('marketplace plugins run on their own in Rust, and links are really fetched', async () => {
  const text = JSON.stringify({ tunepanePlugin: 1, id: 'ci-test', name: 'CI test', version: '1.0', permissions: ['control'], code: "tunepane.status(typeof fetch + ' ' + typeof window); tunepane.on('song', (s) => tunepane.volume(41));" });
  await b.page.evaluate(() => { window.__heard = []; const { addon, volume } = window.__byco; window.__byco.addon = (...a) => { window.__heard.push(a); addon(...a); }; window.__byco.volume = (n) => { window.__heard.push(n); volume(n); }; });
  await invoke('addon_install', { text, source: '' });
  assert.ok(existsSync(`${process.env.APPDATA}\\dev.byco.desktop\\plugins\\ci-test.json`));
  await invoke('addon_start', { id: 'ci-test', options: {}, now: { id: 'abcdefghijk', title: 'x', playing: true } });
  await sleep(800);
  assert.deepEqual(await b.page.evaluate(() => window.__heard), [['ci-test', 'status', 'undefined undefined'], 41]);
  await invoke('addon_remove', { id: 'ci-test' });
  assert.deepEqual(await invoke('addon_list'), []);
  const said = [];
  for (const url of ['http://example.com', 'https://example.com', 'file:///C:/Windows/win.ini']) said.push(await invoke('market_fetch', { url }).catch((e) => e.message));
  assert.match(said[0], /https/);
  assert.match(said[1], /no Tunepane theme/);
  assert.match(said[2], /https/);
});
await check('listening history is kept on this PC and can be cleared', async () => {
  const history = { songs: { a: { t: 'Ünï', a: 'B', s: 12.5, n: 1 } }, days: { '2026-01-01': 12.5 } };
  await invoke('history_set', { history });
  assert.deepEqual(await invoke('history_get'), history);
  await invoke('history_set', { history: null });
  assert.equal(await invoke('history_get'), null);
});
await check('themes reach the disk through Rust', async () => {
  await nav(b.page, 'themes').click(); // The mini player closed it.
  await b.page.getByRole('button', { name: 'Northern Lights', exact: true }).click();
  await sleep(1500);
  assert.equal(settings().theme, 'northern-lights');
  await b.page.screenshot({ path: 'shots/theme.png' });
});
await check('memory and CPU readings', async () => {
  await nav(b.page, 'performance').click();
  await sleep(4500);
  const tiles = (await b.page.locator('#byco .tile').allTextContents()).join(', ');
  assert.match(tiles, /\d+ MB/);
  await b.page.screenshot({ path: 'shots/performance.png' });
  return tiles;
});
await check('plays real music', async () => {
  await nav(b.page, 'home').click();
  await b.page.locator('ytmusic-two-row-item-renderer ytmusic-play-button-renderer').first().evaluate((e) => e.click());
  await sleep(12000);
  await b.page.screenshot({ path: 'shots/playing.png' });
  const state = await b.page.evaluate(() => {
    const v = document.querySelector('video');
    return { time: v?.currentTime ?? 0, paused: v?.paused, title: navigator.mediaSession.metadata?.title, error: document.querySelector('.ytp-error, yt-playability-error-supported-renderers')?.innerText };
  });
  assert.ok(state.time > 1 && !state.paused, JSON.stringify(state));
  return JSON.stringify(state);
}, false); // YouTube often refuses to stream to data-centre addresses.
await check('finds synced lyrics in the real library', async () => {
  await b.page.evaluate(() => {
    document.querySelector('#movie_player')?.remove();
    const p = document.createElement('div');
    p.id = 'movie_player';
    p.getVideoData = () => ({ video_id: 'lyrics-check', title: 'Blinding Lights', author: 'The Weeknd' });
    p.getDuration = () => 200;
    document.body.prepend(p);
  });
  // The song's page may be missing here, as nothing streams, so show its Lyrics tab directly.
  await b.page.evaluate(() => {
    document.querySelector('ytmusic-app-layout').setAttribute('player-page-open', '');
    document.querySelector('#side-panel ytmusic-tab-renderer').setAttribute('page-type', 'MUSIC_PAGE_TYPE_TRACK_LYRICS');
  });
  await b.page.locator('#byco-lyrics .line').first().waitFor({ timeout: 25000 });
  const count = await b.page.locator('#byco-lyrics .line').count();
  assert.ok(count > 10, `${count} lines`);
  await b.page.screenshot({ path: 'shots/lyrics.png' });
  await b.page.evaluate(() => {
    document.querySelector('#movie_player').remove();
    document.querySelector('ytmusic-app-layout').removeAttribute('player-page-open');
    document.querySelector('#side-panel ytmusic-tab-renderer').removeAttribute('page-type');
  });
  return `${count} timed lines`;
}, false);
await check('closing the window keeps Tunepane running, and a second launch joins it', async () => {
  execSync('taskkill /IM Tunepane.exe'); // A polite close, like the X button.
  await sleep(1500);
  assert.equal(running(), 1, 'still running after close');
  assert.equal(await b.page.locator('#byco-bg').isVisible(), false, 'backdrop stops while hidden');
  spawn(EXE);
  await sleep(2500);
  assert.equal(running(), 1, 'only one copy');
  assert.equal(await b.page.locator('#byco-bg').isVisible(), true, 'backdrop is back');
});
await check('the browser session and settings survive a restart', async () => {
  await b.context.addCookies([{ name: 'byco-test', value: 'kept', domain: '.youtube.com', path: '/', secure: true, httpOnly: true, expires: Date.now() / 1000 + 86400 }]);
  await sleep(35000); // Chromium writes cookies to disk every 30 seconds.
  await stop(b);
  b = await launch();
  await nav(b.page, 'home').waitFor({ timeout: 60000 });
  assert.ok((await b.context.cookies('https://music.youtube.com')).some((c) => c.name === 'byco-test'), 'session kept');
  assert.equal(await b.page.evaluate(() => document.documentElement.style.getPropertyValue('--b-p')), '#10b981');
});
// Private working set: what Task Manager calls Memory. For information, not a pass mark.
const privateMb = () => Number(powershell(`$ids = @(Get-Process Tunepane).Id; $all = Get-CimInstance Win32_Process; do { $n = $ids.Count; $ids = @($ids) + @($all | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object ProcessId) } while ($ids.Count -gt $n); [int](((Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -in $ids }) | Measure-Object WorkingSetPrivate -Sum).Sum / 1MB)`));
await check('memory as Task Manager counts it', async () => {
  await sleep(10000); // With the moving aurora backdrop.
  const open = privateMb();
  await nav(b.page, 'performance').click();
  await b.page.getByRole('switch', { name: 'Low RAM Mode' }).click();
  await nav(b.page, 'home').click();
  await sleep(15000);
  const low = privateMb();
  execSync('taskkill /IM Tunepane.exe');
  await sleep(15000);
  return `open ${open} MB, Low RAM Mode ${low} MB, in the tray with Low RAM Mode ${privateMb()} MB`;
}, false);
await check('Low RAM Mode restarts into the smaller setting, keeping the session', async () => {
  const args = () => powershell(`Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' } | ForEach-Object { $_.CommandLine }`);
  assert.ok(!args().includes('--enable-low-end-device-mode'), 'not before');
  assert.equal(settings().lowRam, true);
  spawn(EXE); // Back from the tray.
  await sleep(2500);
  await nav(b.page, 'performance').click();
  const before = running();
  await b.page.getByRole('button', { name: 'Restart now' }).click().catch(() => {});
  await b.browser.close().catch(() => {});
  await sleep(6000);
  for (const end = Date.now() + 45000; ;) {
    try {
      const browser = await chromium.connectOverCDP('http://127.0.0.1:9333');
      const context = browser.contexts()[0], page = context.pages()[0] ?? await context.waitForEvent('page');
      b = { browser, context, page };
      break;
    } catch (e) { if (Date.now() > end) { await diagnose(); throw e; } await sleep(500); }
  }
  await nav(b.page, 'home').waitFor({ timeout: 60000 });
  assert.equal(running(), before, 'one copy');
  assert.ok(args().includes('--enable-low-end-device-mode'), args());
  assert.ok((await b.context.cookies('https://music.youtube.com')).some((c) => c.name === 'byco-test'), 'session kept');
  await nav(b.page, 'performance').click();
  await sleep(3000);
  assert.equal(await b.page.getByRole('button', { name: 'Restart now' }).isVisible(), false);
  await nav(b.page, 'home').click();
  await b.page.screenshot({ path: 'shots/low.png' });
  await sleep(15000);
  return `after the restart ${privateMb()} MB`;
});
await check('sign out removes the session', async () => {
  await b.page.evaluate(() => window.__TAURI_INTERNALS__.invoke('sign_out'));
  await sleep(4000);
  assert.ok(!(await b.context.cookies('https://music.youtube.com')).some((c) => c.name === 'byco-test'));
  assert.ok(existsSync(SETTINGS), 'settings are not part of the session');
});
await check('Google accepts the sign-in page and gets no access to Tunepane', async () => {
  await nav(b.page, 'account').click({ timeout: 60000 });
  await b.page.getByRole('button', { name: 'Sign in with Google' }).click();
  await b.page.waitForURL(/accounts\.google\.com/, { timeout: 30000 });
  const shown = await b.page.locator('#identifierId').waitFor({ timeout: 20000 }).then(() => true, () => false);
  await b.page.screenshot({ path: 'shots/sign-in.png' });
  const { origin, pathname } = new URL(b.page.url());
  const says = await b.page.evaluate(() => document.body.innerText.slice(0, 400));
  assert.ok(shown, `no email box at ${origin}${pathname}, inputs: ${await b.page.locator('input').evaluateAll((all) => all.map((i) => `${i.type}#${i.id}`).join(' '))}, page says: ${says}`);
  const access = await b.page.evaluate(() => window.__TAURI_INTERNALS__?.invoke('settings_get').then(() => 'allowed', () => 'refused') ?? 'refused');
  assert.equal(access, 'refused');
});
for (const name of ['frame', 'maximized', 'google', 'home', 'theme', 'performance', 'low', 'playing', 'sign-in']) if (existsSync(`shots/${name}.png`)) logShot(name);
await stop(b);
process.exit(failed ? 1 : 0);
