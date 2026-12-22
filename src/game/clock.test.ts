import { describe, expect, it } from 'vitest';
import { formatClock, formatSpent, inTimeTrouble, parseClock, parseTimeControl } from './clock';

describe('clock parsing', () => {
  it('reads Chess.com clock comments', () => {
    expect(parseClock('[%clk 0:02:58.4]')).toBeCloseTo(178.4);
    expect(parseClock('[%clk 1:00:00] [%timestamp 12]')).toBe(3600);
    expect(parseClock('a nice move')).toBeUndefined();
  });

  it('reads time controls', () => {
    expect(parseTimeControl('180+2')).toEqual({ base: 180, increment: 2 });
    expect(parseTimeControl('600')).toEqual({ base: 600, increment: 0 });
    expect(parseTimeControl('1/86400')).toBeNull();
    expect(parseTimeControl(undefined)).toBeNull();
  });

  it('flags time trouble at 10% of the base time, with a 10 second floor', () => {
    expect(inTimeTrouble(17, { base: 180, increment: 0 })).toBe(true);
    expect(inTimeTrouble(19, { base: 180, increment: 0 })).toBe(false);
    expect(inTimeTrouble(9, { base: 60, increment: 0 })).toBe(true); // 10% of 60 is 6, floor 10
  });

  it('formats clocks and time spent', () => {
    expect(formatClock(178.4)).toBe('2:58');
    expect(formatClock(4.2)).toBe('0:04.2');
    expect(formatClock(3723)).toBe('1:02:03');
    expect(formatSpent(0.4)).toBe('0.4s');
    expect(formatSpent(12.3)).toBe('12s');
    expect(formatSpent(65)).toBe('1m 05s');
  });
});
