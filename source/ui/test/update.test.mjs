// Older copies of Tunepane update themselves from the public release, on real Windows.
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

if (!process.env.CI) throw new Error('Runs only on a throwaway CI machine: it installs, updates and closes Tunepane.');
const EXE = `${process.env.LOCALAPPDATA}\\Tunepane\\Tunepane.exe`;
const FOLDER = `${process.env.APPDATA}\\dev.byco.desktop`;
const NEWEST = (await (await fetch('https://raw.githubusercontent.com/nshinjii/tunepane/main/latest.json')).json()).version;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = (kind, text) => console.log(`::${kind}::${text.replace(/\r?\n/g, ' ').slice(0, 900)}`);
const powershell = (script) => execSync('powershell -NoProfile -Command -', { input: script }).toString().trim();
const running = () => execSync('tasklist /FI "IMAGENAME eq Tunepane.exe" /NH').toString().includes('Tunepane.exe');
const version = () => powershell(`(Get-Item '${EXE}').VersionInfo.ProductVersion`);
async function until(what, f, seconds = 90) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(1000)) {
    try { if (await f()) return; } catch { /* not yet */ }
  }
  throw new Error(`Never happened: ${what}`);
}

async function connect() {
  let browser;
  await until('Tunepane opens', async () => { browser = await chromium.connectOverCDP('http://127.0.0.1:9333'); return true; });
  const context = browser.contexts()[0];
  const page = context.pages()[0] ?? await context.waitForEvent('page');
  await page.locator('#byco nav button').first().waitFor({ timeout: 60000 }); // The newest one may be from before the tools button.
  return { browser, page };
}
async function start(old) {
  execSync(`"old\\${old}.exe" /S`);
  assert.equal(version(), old);
  spawn(EXE, { detached: true, stdio: 'ignore' }).unref();
  const b = await connect();
  await b.page.locator('#byco nav .tools').click();
  await b.page.locator('#byco [data-id=settings]').click();
  await b.page.getByRole('button', { name: 'Check for updates' }).click();
  return b;
}
async function kill() {
  try { execSync('taskkill /IM Tunepane.exe /T /F', { stdio: 'ignore' }); } catch { /* already closed */ }
  await sleep(2000);
}

for (const root of ['HKLM', 'HKCU']) {
  execSync(`reg add "${root}\\Software\\Policies\\Microsoft\\Edge\\WebView2\\AdditionalBrowserArguments" /v Tunepane.exe /t REG_SZ /d "--remote-debugging-port=9333" /f`);
}
mkdirSync(FOLDER, { recursive: true });
writeFileSync(`${FOLDER}\\settings.json`, '{"closeToTray":false,"lowRam":true}');

let failed = false;
async function check(name, f) {
  try { report('notice', `PASS ${name}: ${(await f()) ?? ''}`); } catch (e) { failed = true; report('error', `FAIL ${name}: ${e.message}`); }
  await kill();
}

await check('Restart and update installs the new version, opens it and keeps the settings', async () => {
  const old = await start('1.7.9');
  await old.page.getByText(`Tunepane ${NEWEST} is ready.`).waitFor({ timeout: 120000 });
  await old.page.getByRole('button', { name: 'Restart and update' }).click();
  await until('the new version is installed', () => version() === NEWEST);
  await old.browser.close().catch(() => {});
  const { page } = await connect();
  const info = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('app_info'));
  assert.equal(info.version, NEWEST);
  assert.equal((await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('settings_get'))).lowRam, true);
  return `1.7.9 became ${info.version}`;
});

await check('a waiting update installs on quitting, and Tunepane stays closed', async () => {
  const old = await start('1.7.9');
  await old.page.getByText(`Tunepane ${NEWEST} is ready.`).waitFor({ timeout: 120000 });
  await old.browser.close().catch(() => {});
  powershell("(Get-Process Tunepane | Where-Object MainWindowHandle -ne 0).CloseMainWindow()");
  await until('the new version is installed', () => version() === NEWEST);
  await sleep(6000);
  assert.equal(running(), false, 'stays closed');
});

await check('a file signed with another key is refused', async () => {
  const old = await start('1.7.8');
  const problem = await old.page.getByText('Couldn’t download the update').textContent({ timeout: 120000 });
  assert.equal(version(), '1.7.8');
  return problem;
});
process.exit(failed ? 1 : 0);
