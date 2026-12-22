// Copies the single-threaded lite Stockfish WASM build into public/engine so Vite serves it.
// Runs automatically before dev/build (see package.json). The files are gitignored.
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish');
const dest = join(root, 'public', 'engine');
mkdirSync(dest, { recursive: true });
for (const [from, to] of [
  ['bin/stockfish-19-lite-single.js', 'stockfish.js'],
  ['bin/stockfish-19-lite-single.wasm', 'stockfish.wasm'],
  ['Copying.txt', 'STOCKFISH-LICENSE.txt'],
]) {
  copyFileSync(join(src, from), join(dest, to));
}
console.log('Stockfish copied to public/engine');
