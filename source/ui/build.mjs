// Bundles the interface into one script, which the Rust app injects into the music page.
import { build } from 'esbuild';

await build({
  entryPoints: ['ui/src/main.ts'],
  outfile: 'ui/dist/byco.js',
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'chrome120',
  loader: { '.css': 'text' },
  legalComments: 'none',
});
