import type { Engine, SearchOptions, SearchResult } from './stockfish';

/**
 * Remembers recent single-line searches by position, so the same position shows the same verdict
 * everywhere (a chat check, then the eval bar when that line is opened) instead of being searched
 * again with slightly different results.
 */
const MAX_ENTRIES = 300;
const cache = new Map<string, SearchResult>();

/** Position key without move counters. */
const keyOf = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export function cachedResult(fen: string, minDepth: number): SearchResult | undefined {
  const r = cache.get(keyOf(fen));
  return r && r.depth >= minDepth ? r : undefined;
}

function remember(fen: string, r: SearchResult) {
  const key = keyOf(fen);
  cache.delete(key);
  cache.set(key, r);
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
}

/** Wraps an engine: single-line depth searches are answered from, and saved to, the shared cache. */
export function withSearchCache(engine: Engine): Engine {
  return {
    newGame: () => engine.newGame(),
    async search(fen: string, opts: SearchOptions, signal?: AbortSignal): Promise<SearchResult> {
      const cacheable = opts.multiPV === 1 && opts.depth !== undefined && opts.movetime === undefined;
      if (cacheable) {
        const hit = cachedResult(fen, opts.depth!);
        if (hit) return hit;
      }
      const r = await engine.search(fen, opts, signal);
      if (cacheable && r.lines.length > 0) remember(fen, r);
      return r;
    },
  };
}
