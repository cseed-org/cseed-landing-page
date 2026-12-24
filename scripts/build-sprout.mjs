// Minifies the sprout mascot's script (src/mascot/c-sprout-guy.js) into public/scripts.
// Runs before `astro dev` and `astro build`, so the page always loads the current source.
import { build } from 'esbuild';

await build({
  entryPoints: ['src/mascot/c-sprout-guy.js'],
  outfile: 'public/scripts/c-sprout-guy.min.js',
  minify: true,
  legalComments: 'inline', // keeps the MIT notice from the original little guy
  target: 'es2020',
  logLevel: 'warning',
});
