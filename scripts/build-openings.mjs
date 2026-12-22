// Builds src/analysis/openings.json from the lichess chess-openings dataset (CC0),
// https://github.com/lichess-org/chess-openings (TSVs saved in data/openings/).
// Every position along every named line counts as theory. Each position maps to the
// name of the line that ends there, or else the nearest named position before it.
// Run: node scripts/build-openings.mjs
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Chess } from 'chess.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'data', 'openings');

/** Position key: piece placement, side to move, castling, en passant (no move counters). */
const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');

const lines = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.tsv')).sort()) {
  const rows = readFileSync(join(dir, file), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [eco, name, pgn] = row.split('\t');
    lines.push({ eco, name, pgn });
  }
}

const named = new Map(); // epd -> name of a line ending there (shortest line wins)
const paths = []; // for each line, the epds along it
for (const { name, pgn } of lines) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const path = chess.history({ verbose: true }).map((m) => epd(m.after));
  paths.push(path);
  const end = path[path.length - 1];
  if (!named.has(end)) named.set(end, name);
}

const positions = new Map(named);
for (const path of paths) {
  let last = '';
  for (const key of path) {
    last = named.get(key) ?? last;
    if (!positions.has(key)) positions.set(key, last);
  }
}

const names = [...new Set(positions.values())].sort();
const index = new Map(names.map((n, i) => [n, i]));
const out = { names, positions: Object.fromEntries([...positions].map(([k, n]) => [k, index.get(n)])) };
writeFileSync(join(root, 'src', 'analysis', 'openings.json'), JSON.stringify(out));
console.log(`${lines.length} lines, ${positions.size} positions, ${names.length} names`);
