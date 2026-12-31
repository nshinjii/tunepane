// Checks playlist codes. Run with: node --test ui/test/share-code.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

const out = await build({ entryPoints: ['ui/src/share-code.ts'], bundle: true, write: false, format: 'esm' });
const { fromCode, phoneLink, toCode } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
const ids = ['dQw4w9WgXcQ', '-_abcDEF012', 'kJQP7kiw5Fk'];

test('a code gives back the same playlist', () => {
  for (const title of ['Main?', 'русский 🎧 плейлист', '']) assert.deepEqual(fromCode(toCode({ title, ids })), { title, ids });
});
test('it survives a chat: words around it, and line breaks inside it', () => {
  const code = toCode({ title: 'Old', ids });
  assert.deepEqual(fromCode(`try this:\n${code.slice(0, 20)}\n${code.slice(20)} enjoy`), { title: 'Old', ids });
});
test('a damaged code is refused, and other text is left alone', () => {
  const code = toCode({ title: 'Old', ids });
  for (const bad of [code.slice(0, -5), code.replace('kJQP', 'kJQQ'), code.replace('dQw4w9WgXcQ', ''), 'tp1.']) assert.throws(() => fromCode(bad), /missing/);
  assert.equal(fromCode('https://music.youtube.com/playlist?list=PLx'), null);
});
test('phones get the playlist itself, or its first 50 songs', () => {
  assert.equal(phoneLink('PLx', ids), 'https://music.youtube.com/playlist?list=PLx');
  const link = phoneLink(null, Array(80).fill(ids[0]));
  assert.equal(link.split(',').length, 50);
  assert.ok(link.length < 1000, 'fits a QR code');
});
