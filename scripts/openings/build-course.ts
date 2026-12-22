/**
 * Builds an opening course tree (openings trainer, step 1).
 *
 *   npm run course:build -- kid            full build
 *   npm run course:build -- kid --plies 6  quick trial with a shallower tree
 *
 * Reads openings/courses.config.json, queries the Lichess opening explorer (token from
 * LICHESS_TOKEN in .env.local) and evaluates positions with native Stockfish, then writes
 * public/courses/<id>.json for the app. Every explorer response and engine eval is cached in
 * openings/cache/, so reruns are fast and an interrupted build resumes.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeOpeningBook } from '../../src/analysis/openings';
import { StockfishEngine, type EngineTransport } from '../../src/engine/stockfish';
import { buildCourse, checkCourse, type Explorer, type ExplorerResult, type PositionEval } from '../../src/openings/buildTree';
import type { BuildSettings, CourseConfig } from '../../src/openings/types';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(ROOT, 'openings', 'cache');
const EXPLORER_URL = 'https://explorer.lichess.org';
const MIN_GAP_MS = 1100;

// ---------- setup ----------

function readEnv(): Record<string, string> {
  const file = join(ROOT, '.env.local');
  if (!existsSync(file)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]!] = m[2]!.replace(/^["']|["']$/g, '');
  }
  return out;
}

const args = process.argv.slice(2);
const courseId = args.find((a) => !a.startsWith('--'));
const pliesArg = args.includes('--plies') ? Number(args[args.indexOf('--plies') + 1]) : undefined;
const token = process.env.LICHESS_TOKEN ?? readEnv().LICHESS_TOKEN;
if (!courseId) throw new Error('Usage: npm run course:build -- <course id> [--plies N]');
if (!token) throw new Error('Missing LICHESS_TOKEN (put it in .env.local).');

const config = JSON.parse(readFileSync(join(ROOT, 'openings', 'courses.config.json'), 'utf8')) as {
  defaults: BuildSettings;
  courses: (CourseConfig & { settings?: Partial<BuildSettings> })[];
};
const course = config.courses.find((c) => c.id === courseId);
if (!course) throw new Error(`No course "${courseId}" in openings/courses.config.json`);
const settings: BuildSettings = { ...config.defaults, ...course.settings, ...(pliesArg ? { maxPlies: pliesArg } : {}) };

mkdirSync(join(CACHE, 'explorer'), { recursive: true });

// ---------- Lichess explorer with disk cache and throttling ----------

let lastRequest = 0;
let requests = 0;
let cacheHits = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function explorerGet(path: string, params: Record<string, string>): Promise<ExplorerResult> {
  const url = `${EXPLORER_URL}${path}?${new URLSearchParams(params)}`;
  const file = join(CACHE, 'explorer', `${createHash('sha1').update(url).digest('hex')}.json`);
  if (existsSync(file)) {
    cacheHits++;
    return JSON.parse(readFileSync(file, 'utf8')) as ExplorerResult;
  }
  for (let attempt = 1; ; attempt++) {
    const wait = lastRequest + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastRequest = Date.now();
    requests++;
    let res: Response;
    try {
      res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    } catch (e) {
      if (attempt >= 5) throw e;
      await sleep(5000 * attempt);
      continue;
    }
    if (res.status === 429) {
      console.log('  Lichess asked us to slow down; waiting 60s…');
      await sleep(60_000);
      continue;
    }
    if (!res.ok) {
      if (attempt >= 5 || res.status === 401 || res.status === 403) {
        throw new Error(`Explorer ${res.status} for ${path} (${res.status === 401 ? 'check LICHESS_TOKEN' : 'giving up'})`);
      }
      await sleep(5000 * attempt);
      continue;
    }
    const raw = (await res.json()) as ExplorerResult & { moves: (ExplorerResult['moves'][number] & Record<string, unknown>)[] };
    const result: ExplorerResult = {
      white: raw.white,
      draws: raw.draws,
      black: raw.black,
      moves: raw.moves.map((m) => ({ uci: m.uci, san: m.san, white: m.white, draws: m.draws, black: m.black })),
    };
    writeFileSync(file, JSON.stringify(result));
    return result;
  }
}

const explorer: Explorer = {
  lichess: (fen, ratings, speeds) =>
    explorerGet('/lichess', {
      variant: 'standard',
      fen,
      ratings: ratings.join(','),
      speeds: speeds.join(','),
      moves: '30',
      topGames: '0',
      recentGames: '0',
    }),
  masters: (fen) => explorerGet('/masters', { fen, moves: '30', topGames: '0' }),
};

// ---------- native Stockfish with an eval cache ----------

function childProcessTransport(command: string): EngineTransport {
  // `nice -n 19`: the lowest CPU priority, so anything you're doing comes first.
  const child = spawn('nice', ['-n', '19', command], { stdio: ['pipe', 'pipe', 'ignore'] });
  child.stdout.setEncoding('utf8');
  let buffer = '';
  return {
    send: (cmd) => {
      if (!child.stdin.destroyed) child.stdin.write(cmd + '\n');
    },
    start(onLine, onError) {
      child.stdout.on('data', (chunk: string) => {
        buffer += chunk;
        let nl: number;
        while ((nl = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (line) onLine(line);
        }
      });
      child.on('error', (e) => onError(`Stockfish failed to start (${command}): ${e.message}`));
    },
    terminate: () => child.kill(),
  };
}

const stockfishPath = process.env.STOCKFISH_PATH ?? ['/opt/homebrew/bin/stockfish', '/usr/local/bin/stockfish'].find(existsSync) ?? 'stockfish';
// Gentle by default (2 threads, lowest priority) so the Mac stays cool and usable; STOCKFISH_THREADS to change.
const threads = Math.max(1, Number(process.env.STOCKFISH_THREADS ?? 2));
const sf = new StockfishEngine(childProcessTransport(stockfishPath), { hashMb: 256, threads });

const evalFile = join(CACHE, `evals-d${settings.depth}.json`);
const evalCache: Record<string, PositionEval> = existsSync(evalFile) ? JSON.parse(readFileSync(evalFile, 'utf8')) : {};
let newEvals = 0;
const saveEvals = () => writeFileSync(evalFile, JSON.stringify(evalCache));
const evalKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

const engine = {
  async evaluate(fen: string): Promise<PositionEval> {
    const k = evalKey(fen);
    const hit = evalCache[k];
    if (hit) return hit;
    const r = await sf.search(fen, { depth: settings.depth, multiPV: 1 });
    const line = r.lines[0];
    if (!line) throw new Error(`No evaluation for ${fen}`);
    const value: PositionEval = { score: line.score, pv: line.pv.slice(0, 12) };
    evalCache[k] = value;
    if (++newEvals % 25 === 0) saveEvals();
    return value;
  },
};

// ---------- build ----------

const book = makeOpeningBook(JSON.parse(readFileSync(join(ROOT, 'src', 'analysis', 'openings.json'), 'utf8')));
const started = Date.now();
console.log(`Building "${course.name}" (${course.side}), up to ${settings.maxPlies} plies, depth ${settings.depth}, Stockfish ${threads} threads`);

const progress = setInterval(() => {
  const mins = ((Date.now() - started) / 60000).toFixed(1);
  console.log(`  … ${mins} min · explorer ${requests} requests (+${cacheHits} cached) · ${newEvals} new evals`);
}, 30_000);

try {
  const result = await buildCourse({ course, settings, explorer, engine, book, log: (m) => console.log(m) });
  saveEvals();
  const outDir = join(ROOT, 'public', 'courses');
  mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, `${course.id}${pliesArg ? `.trial-${pliesArg}` : ''}.json`);
  writeFileSync(outFile, JSON.stringify(result));
  const problems = checkCourse(result);
  console.log(`\nWrote ${outFile}`);
  console.log(
    `  ${result.stats.nodes} nodes · ${result.stats.myMoveCards} my-move cards · ${result.stats.mistakes} punishable mistakes · deepest ply ${result.stats.maxPly}`,
  );
  console.log(`  ${requests} explorer requests (+${cacheHits} cached) · ${newEvals} new evals · ${((Date.now() - started) / 60000).toFixed(1)} min`);
  console.log(problems.length ? `  Acceptance checks: ${problems.length} problem(s)\n   - ${problems.join('\n   - ')}` : '  Acceptance checks: all passed');
} finally {
  clearInterval(progress);
  saveEvals();
  sf.terminate();
}
