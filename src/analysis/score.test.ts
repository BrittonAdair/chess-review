import { describe, expect, it } from 'vitest';
import { expectedPoints, formatScore, whiteExpectedPoints } from './score';

describe('expected points', () => {
  it('is 0.5 at equality and symmetric', () => {
    expect(whiteExpectedPoints({ kind: 'cp', cp: 0 })).toBe(0.5);
    const up = whiteExpectedPoints({ kind: 'cp', cp: 300 });
    const down = whiteExpectedPoints({ kind: 'cp', cp: -300 });
    expect(up + down).toBeCloseTo(1, 12);
  });

  it('matches the spec formula', () => {
    // 1 / (1 + e^(-0.0035 * 200)) = 0.66818...
    expect(whiteExpectedPoints({ kind: 'cp', cp: 200 })).toBeCloseTo(0.668188, 5);
  });

  it('treats forced mate as 1 for the winner and 0 for the loser', () => {
    const mate = { kind: 'mate', moves: 3, winner: 'b' } as const;
    expect(expectedPoints(mate, 'b')).toBe(1);
    expect(expectedPoints(mate, 'w')).toBe(0);
  });

  it('flips perspective for Black', () => {
    expect(expectedPoints({ kind: 'cp', cp: 200 }, 'b')).toBeCloseTo(1 - 0.668188, 5);
  });
});

describe('formatScore', () => {
  it.each([
    [{ kind: 'cp', cp: 134 }, '+1.3'],
    [{ kind: 'cp', cp: -47 }, '-0.5'],
    [{ kind: 'cp', cp: 3 }, '0.0'],
    [{ kind: 'mate', moves: 3, winner: 'w' }, 'M3'],
    [{ kind: 'mate', moves: 2, winner: 'b' }, '-M2'],
    [{ kind: 'mate', moves: 0, winner: 'b' }, '0-1'],
  ] as const)('%o -> %s', (score, label) => {
    expect(formatScore(score)).toBe(label);
  });
});
