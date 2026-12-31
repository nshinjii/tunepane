// Reading exported playlists and telling songs apart. Run with: node --test ui/test/transfer.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const out = await build({ entryPoints: ['ui/src/transfer.ts'], bundle: true, write: false, format: 'esm' });
const { readLists, sameSong } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);

test('a spreadsheet from Exportify, with commas, quotes and a line break in it', () => {
  const file = '\ufeffTrack URI,Track Name,Album Name,Artist Name(s)\r\nx,"Hello, ""World""",A,"One;Two"\r\ny,"Two\nLines",B,Three\r\n';
  assert.deepEqual(readLists(file, 'late_night_drive.csv'), [{ name: 'late night drive', songs: [{ title: 'Hello, "World"', artist: 'One;Two' }, { title: 'Two\nLines', artist: 'Three' }] }]);
});
test('several playlists in one file', () => {
  assert.deepEqual(readLists('Track name,Artist name,Playlist name\na,b,One\nc,d,Two\ne,f,One', 'x.csv').map((l) => [l.name, l.songs.length]), [['One', 2], ['Two', 1]]);
  const own = { playlists: [{ name: 'Main?', items: [{ track: { trackName: 'Kids', artistName: 'MGMT' } }, { track: null, episode: {} }] }, { name: 'Empty', items: [] }] };
  assert.deepEqual(readLists(JSON.stringify(own), 'Playlist1.json'), [{ name: 'Main?', songs: [{ title: 'Kids', artist: 'MGMT' }] }]);
});
test('a plain list, and a file with nothing in it', () => {
  assert.deepEqual(readLists('1. MGMT - Kids\nFrank Ocean – White Ferrari\n\nnotes', 'mine.txt'), [{ name: 'mine', songs: [{ artist: 'MGMT', title: 'Kids' }, { artist: 'Frank Ocean', title: 'White Ferrari' }] }]);
  assert.deepEqual(readLists('milk\neggs', 'x.txt'), []);
});
test('the same song under other names, but not another version or artist', () => {
  const got = (title, artist) => ({ id: 'x', title, artist });
  assert.ok(sameSong({ title: 'Let Down - Remastered', artist: 'Radiohead' }, got('Let Down', 'Radiohead')));
  assert.ok(sameSong({ title: 'No Angels (feat. Ella Eyre)', artist: 'Bastille,Ella Eyre' }, got('No Angels', 'Bastille & Ella Eyre')));
  assert.ok(sameSong({ title: 'Déjà Vu', artist: 'Beyoncé' }, got('Deja Vu', 'Beyonce')));
  assert.ok(!sameSong({ title: 'Kids', artist: 'MGMT' }, got('Kids', 'Robbie Williams')));
  assert.ok(!sameSong({ title: 'Kids', artist: 'MGMT' }, got('Kids (Live)', 'MGMT')));
  assert.ok(!sameSong({ title: 'Kids', artist: 'MGMT' }, got('Kids (Sped Up)', 'MGMT')));
});
