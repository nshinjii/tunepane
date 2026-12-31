// What YouTube's player reports, in plain words. Run with: node --test ui/test/song-stats.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const out = await build({ entryPoints: ['ui/src/song-stats.ts'], bundle: true, write: false, format: 'esm' });
const { songStats } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);

test('a song with a video', () => {
  assert.deepEqual(songStats({ codecs: 'vp09.00.51.08 (248) / opus (251)', volume: '80% / 50% (content loudness 4.0dB)', buffer_health_seconds: '42.31 s', bandwidth_kbps: '850 Kbps', resolution: '1920x1080@25 / 1920x1080@25' }),
    [['Sound', 'Opus, about 160 kbps'], ['Volume', '80%, turned down to 50% to match other songs'], ['Loaded ahead', '42 seconds'], ['Connection', '850 kbps'], ['Picture', '1920 by 1080']]);
});
test('sound alone, a kind it doesn’t know, and nothing at all', () => {
  assert.deepEqual(songStats({ codecs: 'mp4a.40.2 (140)', volume: '100%/100% (cont.-23.3dB tgt.-12.3dB)', resolution: '0x0' }), [['Sound', 'AAC, about 128 kbps'], ['Volume', '100%']]);
  assert.deepEqual(songStats({ codecs: 'opus (999)' }), [['Sound', 'opus (999)']]);
  assert.deepEqual(songStats({ codecs: '', buffer_health_seconds: '0.00 s' }), []);
});
