/** Opening book built from the lichess chess-openings dataset (CC0). See scripts/build-openings.mjs. */

export interface OpeningBook {
  /** True if the position (FEN) appears along any named opening line. */
  has(fen: string): boolean;
  /** The opening name for a book position ('' if it comes before any named line). */
  name(fen: string): string | undefined;
}

interface OpeningData {
  names: string[];
  positions: Record<string, number>;
}

/** Position key: piece placement, side to move, castling, en passant (move counters dropped). */
export function positionKey(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function makeOpeningBook(data: OpeningData): OpeningBook {
  const lookup = (fen: string) => data.positions[positionKey(fen)];
  return {
    has: (fen) => lookup(fen) !== undefined,
    name: (fen) => {
      const i = lookup(fen);
      return i === undefined ? undefined : (data.names[i] ?? '');
    },
  };
}

let loading: Promise<OpeningBook> | null = null;

/** Loads the book on first use; it is a separate chunk so the first page load stays small. */
export function loadOpeningBook(): Promise<OpeningBook> {
  loading ??= import('./openings.json').then((m) => makeOpeningBook(m.default as OpeningData));
  return loading;
}
