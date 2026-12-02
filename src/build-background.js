import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';

const license = await readFile(new URL('./react-bits-waves/LICENSE.md', import.meta.url), 'utf8');
await build({
  entryPoints: { background: 'src/background.jsx' },
  outdir: 'public/generated',
  bundle: true,
  minify: true,
  jsx: 'automatic',
  banner: { js: '/*!\n' + license + '\n*/' },
});
