// Lyrics parsing and matching, without a browser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const load = async (file) => {
  const out = await build({ entryPoints: [file], bundle: true, write: false, format: 'esm' });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
};
const { parseLrc, lineAt } = await load('ui/src/lyrics/lrc.ts');
const { tidy } = await load('ui/src/lyrics/find.ts');

test('reads lines, repeats, offsets and word times', () => {
  const lines = parseLrc('[ar:Someone]\n[offset:500]\n[00:10.50][01:00.50]again and again\n[00:20.5]<00:20.50>one <00:21.50>two\nno time');
  assert.deepEqual(lines.map((l) => [l.start, l.text]), [[10, 'again and again'], [20, 'one two'], [60, 'again and again']]);
  assert.deepEqual(lines[1].words.map((w) => [w.text, w.start, w.end]), [['one ', 20, 21], ['two', 21, 60]]);
  const guessed = lines[0].words;
  assert.equal(guessed.map((w) => w.text).join(''), 'again and again');
  assert.ok(guessed.every((w, i) => w.end > w.start && (i === 0 || w.start === guessed[i - 1].end)) && guessed.at(-1).end <= 20);
  assert.deepEqual([5, 10, 19.9, 20, 99].map((t) => lineAt(lines, t)), [-1, 0, 0, 1, 2]);
  assert.deepEqual(parseLrc('just words'), []);
});

test('tidies titles without spoiling real ones', () => {
  const t = (title, artist) => tidy({ title, artist }).title;
  assert.equal(t('The Testers - Paper Boats (Official Music Video) [HD]', 'The Testers'), 'Paper Boats');
  assert.equal(t('Paper Boats (Part 2)', 'The Testers'), 'Paper Boats (Part 2)');
  assert.equal(t('Day - Night', 'The Testers'), 'Day - Night');
  assert.equal(tidy({ title: 'x', artist: 'The Testers - Topic' }).artist, 'The Testers');
});
