import { describe, expect, it } from 'vitest';
import { loadOpeningBook } from './openings';
import { sanTokens, tagOpening } from './openingTag';

describe('sanTokens', () => {
  it('strips headers, comments, move numbers and results', () => {
    const pgn = '[Event "x"]\n[White "a"]\n\n1. e4 {[%clk 0:03:00]} 1... c5 {[%clk 0:02:59]} 2. Nf3 $1 d6 1-0';
    expect(sanTokens(pgn)).toEqual(['e4', 'c5', 'Nf3', 'd6']);
  });
});

describe('tagOpening', () => {
  it('finds the deepest named line with its family', async () => {
    const book = await loadOpeningBook();
    const tag = tagOpening('1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 a6 6. h3 e5 7. Nde2 h5 *', book)!;
    expect(tag.family).toBe('Sicilian Defense');
    expect(tag.name).toMatch(/^Sicilian Defense: Najdorf/);
    expect(tag.moves.slice(0, 10)).toEqual(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);
  });

  it('names even offbeat first moves, and returns null outside the book', async () => {
    const book = await loadOpeningBook();
    expect(tagOpening('1. h4 h5 *', book)?.family).toBe('Kádas Opening');
    // A game from a custom position (an endgame) has no opening.
    expect(tagOpening('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Kd7 *', book)).toBeNull();
  });
});
