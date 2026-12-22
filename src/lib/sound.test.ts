import { describe, expect, it } from 'vitest';
import { soundFor } from './sound';

describe('soundFor', () => {
  it.each([
    ['e4', 'move'],
    ['Nxe5', 'capture'],
    ['Qxf7#', 'check'],
    ['Bb5+', 'check'],
    ['O-O', 'castle'],
    ['O-O-O', 'castle'],
    ['e8=Q', 'promote'],
    ['exd8=N', 'promote'],
  ] as const)('%s -> %s', (san, kind) => {
    expect(soundFor(san)).toBe(kind);
  });
});
