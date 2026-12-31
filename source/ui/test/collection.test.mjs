// Runs everything in the Marketplace's own collection through the real engine.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const dir = mkdtempSync(join(tmpdir(), 'byco-'));
await build({ entryPoints: ['ui/src/market/collection.ts'], outfile: join(dir, 'c.mjs'), bundle: true, format: 'esm', logLevel: 'error' });
const { COLLECTION } = await import(pathToFileURL(join(dir, 'c.mjs')).href);
const run = (cmd, args) => new Promise((done) => execFile(cmd, args, (e, out, err) => done(e ? `${out}${err}` : out)));
await run('cargo', ['build', '-q', '-p', 'byco-core', '--example', 'plugin']);
const engine = join(process.env.CARGO_TARGET_DIR ?? 'target', 'debug/examples/plugin');
/** Options to try each with, and what it should then do. */
const expected = {
  'Skip List': [{ words: 'nobody, some band' }, /Status\("Watching for 2 names\."\)\nStatus\("Skipped First song\."\)\nAct\(Next\)\nStatus\("Skipped Second song\."\)\nAct\(Next\)\n$/],
  'Song Limit': [{ minutes: 1 }, /control\]\nAct\(Next\)\nAct\(Next\)\n$|Control\]\nAct\(Next\)\n$/],
  'Intro Skip': [{ seconds: 60 }, /Act\(Seek\(60\.0\)\)\nAct\(Seek\(60\.0\)\)\n$/],
  'Evening Volume': [{ from: 0, most: 35 }, /Status\("Keeping it quiet\."\)\nAct\(Volume\(35\.0\)\)/],
  'Ear Break': [{ minutes: 0.05 }, /Notify\("Time for a break", "You’ve been listening for 0\.05 minutes\."\)\n$/],
  'Session Counter': [{}, /Status\("1 song, 0 min\."\)\nStatus\("2 songs, 0 min\."\)\n$/],
};
const plugins = COLLECTION.filter((i) => i.type === 'plugin');
test('every plugin is covered', () => assert.deepEqual(plugins.map((p) => p.name).sort(), Object.keys(expected).sort()));
test('each works in the engine', { concurrency: 4 }, async (t) => {
  await Promise.all(COLLECTION.filter((i) => i.type !== 'theme').map((i, n) => t.test(i.name, async () => {
    const file = join(dir, `${n}.json`);
    writeFileSync(file, i.file);
    const [options, wanted] = expected[i.name] ?? [{}, /allowed: \[Look\]\n$/];
    const out = await run(engine, [file, JSON.stringify(options)]);
    assert.doesNotMatch(out, /Failed|Refused|panicked/);
    assert.match(out, wanted);
  })));
});
