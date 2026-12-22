import { describe, expect, it } from 'vitest';
import { matchesTime, timeOptions } from './timeFilter';

const g = (timeClass?: string, timeControl?: string) => ({ timeClass, timeControl });

describe('time filter', () => {
  it('matches a whole speed or one time control', () => {
    expect(matchesTime(g('blitz', '5 min'), null)).toBe(true);
    expect(matchesTime(g('blitz', '5 min'), 'blitz')).toBe(true);
    expect(matchesTime(g('blitz', '5 min'), 'blitz|3 min')).toBe(false);
    expect(matchesTime(g('rapid', '10 min'), 'blitz')).toBe(false);
    expect(matchesTime(g(), 'blitz')).toBe(false); // unlimited games have no speed
  });
  it('treats both sites the same', () => {
    expect(matchesTime(g('ultraBullet', '0.5 min'), 'bullet')).toBe(true);
    expect(matchesTime(g('correspondence'), 'daily')).toBe(true);
  });
  it('lists what is there, with counts, most played control first', () => {
    const o = timeOptions([g('rapid', '10 min'), g('blitz', '3 min'), g('blitz', '5 min'), g('blitz', '5 min'), g()]);
    expect(o.map((x) => [x.name, x.count])).toEqual([['Blitz', 3], ['Rapid', 1]]);
    expect(o[0]!.controls.map((c) => c.value)).toEqual(['blitz|5 min', 'blitz|3 min']);
  });
});
