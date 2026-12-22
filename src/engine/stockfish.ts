import type { EngineLine } from '../analysis/score';
import { parseBestMove, parseInfoLine, sideToMove, toWhiteScore, type UciInfo } from './uci';

export interface SearchOptions {
  /** Stop at this depth. */
  depth?: number;
  /** Or stop after this many milliseconds. */
  movetime?: number;
  multiPV: number;
  /** Called with the best lines found so far each time the engine reports a new result. */
  onProgress?: (partial: SearchResult) => void;
}

export interface SearchResult {
  depth: number;
  /** Sorted by rank, White-perspective scores. */
  lines: EngineLine[];
  bestMove: string | null;
}

/** What the analysis code needs from an engine; lets tests use a fake. */
export interface Engine {
  newGame(): void;
  search(fen: string, opts: SearchOptions, signal?: AbortSignal): Promise<SearchResult>;
}

export class EngineError extends Error {}

const HASH_MB = 32;

/** How the engine talks to a Stockfish process: a Web Worker in the browser, a child process in Node. */
export interface EngineTransport {
  send(cmd: string): void;
  /** Called once by the engine to receive output lines and fatal errors. */
  start(onLine: (line: string) => void, onError: (message: string) => void): void;
  terminate(): void;
}

/** Stockfish in a Web Worker (the single-threaded WASM build served from /engine). */
export function workerTransport(url = `${import.meta.env?.BASE_URL ?? '/'}engine/stockfish.js`): EngineTransport {
  const worker = new Worker(url);
  return {
    send: (cmd) => worker.postMessage(cmd),
    start(onLine, onError) {
      worker.onmessage = (e: MessageEvent) => {
        const text = typeof e.data === 'string' ? e.data : String(e.data);
        for (const line of text.split('\n')) if (line) onLine(line);
      };
      worker.onerror = (e) => {
        e.preventDefault();
        onError('The chess engine failed to load. Try reloading the page.');
      };
    },
    terminate: () => worker.terminate(),
  };
}

/**
 * A Stockfish engine speaking UCI over a transport.
 * Searches are queued and run one at a time; each can be cancelled with an AbortSignal.
 */
export class StockfishEngine implements Engine {
  private transport: EngineTransport;
  private listeners = new Set<(line: string) => void>();
  private ready: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();
  private multiPV = 1;
  private failed: EngineError | null = null;

  /** `options` matter for native Stockfish (build scripts); the browser build is single-threaded. */
  constructor(transport: EngineTransport = workerTransport(), options: { hashMb?: number; threads?: number } = {}) {
    this.transport = transport;
    this.ready = new Promise<void>((resolve, reject) => {
      transport.start(
        (line) => {
          for (const l of [...this.listeners]) l(line);
        },
        (message) => {
          this.failed = new EngineError(message);
          reject(this.failed);
          for (const l of [...this.listeners]) l('__engine_error__');
        },
      );
      this.waitFor('uciok', () => this.send('uci'))
        .then(() => {
          this.send(`setoption name Hash value ${options.hashMb ?? HASH_MB}`);
          if (options.threads && options.threads > 1) this.send(`setoption name Threads value ${options.threads}`);
          return this.waitFor('readyok', () => this.send('isready'));
        })
        .then(resolve, reject);
    });
  }

  newGame(): void {
    this.queue = this.queue
      .then(() => this.ready)
      .then(() => {
        this.send('ucinewgame');
        return this.waitFor('readyok', () => this.send('isready'));
      })
      .catch(() => undefined);
  }

  search(fen: string, opts: SearchOptions, signal?: AbortSignal): Promise<SearchResult> {
    const job = this.queue.then(() => this.runSearch(fen, opts, signal));
    this.queue = job.catch(() => undefined);
    return job;
  }

  terminate(): void {
    this.transport.terminate();
  }

  private async runSearch(fen: string, opts: SearchOptions, signal?: AbortSignal): Promise<SearchResult> {
    await this.ready;
    if (this.failed) throw this.failed;
    if (signal?.aborted) throw abortError();

    if (opts.multiPV !== this.multiPV) {
      this.send(`setoption name MultiPV value ${opts.multiPV}`);
      this.multiPV = opts.multiPV;
    }

    const stm = sideToMove(fen);
    const best = new Map<number, UciInfo>();
    const snapshot = (bestMove: string | null): SearchResult => {
      const ranked = [...best.entries()].sort((a, b) => a[0] - b[0]).map(([, i]) => i);
      return {
        depth: ranked[0]?.depth ?? 0,
        lines: ranked.map((i) => ({ score: toWhiteScore(i.score, stm), pv: i.pv })),
        bestMove,
      };
    };

    return new Promise<SearchResult>((resolve, reject) => {
      const onAbort = () => this.send('stop');
      const listener = (line: string) => {
        if (line === '__engine_error__') {
          cleanup();
          reject(this.failed ?? new EngineError('Engine crashed.'));
          return;
        }
        const info = parseInfoLine(line);
        if (info) {
          const prev = best.get(info.multipv);
          // Lines arrive in increasing depth. Keep the latest exact score;
          // a bound (aspiration fail) only replaces another bound or nothing.
          if (!prev || !info.bound || prev.bound) {
            best.set(info.multipv, info);
            if (opts.onProgress && !info.bound) opts.onProgress(snapshot(best.get(1)?.pv[0] ?? null));
          }
          return;
        }
        const bm = parseBestMove(line);
        if (bm === undefined) return;
        cleanup();
        if (signal?.aborted) {
          reject(abortError());
          return;
        }
        resolve(snapshot(bm));
      };
      const cleanup = () => {
        this.listeners.delete(listener);
        signal?.removeEventListener('abort', onAbort);
      };
      this.listeners.add(listener);
      signal?.addEventListener('abort', onAbort);
      this.send(`position fen ${fen}`);
      this.send(opts.movetime !== undefined ? `go movetime ${opts.movetime}` : `go depth ${opts.depth ?? 14}`);
    });
  }

  private send(cmd: string) {
    this.transport.send(cmd);
  }

  private waitFor(token: string, trigger: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const l = (line: string) => {
        if (line === '__engine_error__') {
          this.listeners.delete(l);
          reject(this.failed);
        } else if (line.trim() === token) {
          this.listeners.delete(l);
          resolve();
        }
      };
      this.listeners.add(l);
      trigger();
    });
  }
}

export function abortError(): DOMException {
  return new DOMException('Analysis cancelled', 'AbortError');
}

export function isAbortError(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

let shared: StockfishEngine | null = null;
let live: StockfishEngine | null = null;

/** The background-analysis engine (pass 1 and pass 2), created on first use. */
export function getEngine(): StockfishEngine {
  shared ??= new StockfishEngine();
  return shared;
}

/** A second engine for explore mode and playback, so live analysis never waits behind the background passes. */
export function getLiveEngine(): StockfishEngine {
  live ??= new StockfishEngine();
  return live;
}
