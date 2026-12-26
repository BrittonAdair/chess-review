import { describe, expect, it } from 'vitest';
import {
  classifyMove,
  gameAccuracy,
  gradeByPointLoss,
  isCritical,
  isMiss,
  moveAccuracy,
  type MoveEvals,
  type MoveFacts,
} from './classify';
import type { Score, Side } from './score';

const cp = (v: number): Score => ({ kind: 'cp', cp: v });
const mate = (moves: number, winner: Side): Score => ({ kind: 'mate', moves, winner });

/** A normal, non-special move by `mover` that is not the engine's top move. */
function facts(overrides: Partial<MoveFacts> = {}): MoveFacts {
  return {
    mover: 'w',
    legalMoves: 30,
    isTheory: false,
    deliversMate: false,
    isEngineTop: false,
    inCheckBefore: false,
    isQueenPromotion: false,
    capturedUndefended: false,
    ...overrides,
  };
}

const label = (f: Partial<MoveFacts>, e: MoveEvals) => classifyMove(facts(f), e).label;

describe('point-loss table', () => {
  // White to move at 0.00 (EP 0.5), result evals chosen to land inside each band.
  it.each([
    [-2, 'best'], //        loss ≈ 0.0018
    [-20, 'excellent'], //  loss ≈ 0.017
    [-50, 'okay'], //       loss ≈ 0.044
    [-100, 'inaccuracy'], // loss ≈ 0.087
    [-200, 'mistake'], //   loss ≈ 0.168
    [-220, 'mistake'], //   loss ≈ 0.236, the lead stretched to 293
    [-300, 'blunder'], //   loss ≈ 0.319, stretched to 435
  ] as const)('0.00 -> %i cp is %s for White', (after, expected) => {
    expect(label({}, { best: cp(0), after: cp(after) })).toBe(expected);
  });

  it('uses the mover perspective for Black', () => {
    expect(label({ mover: 'b' }, { best: cp(0), after: cp(350) })).toBe('blunder');
    expect(label({ mover: 'b' }, { best: cp(0), after: cp(-50) })).toBe('best'); // improved: loss 0
  });

  it('band edges are exclusive upper bounds', () => {
    expect(gradeByPointLoss(0)).toBe('best');
    expect(gradeByPointLoss(0.0019)).toBe('best');
    expect(gradeByPointLoss(0.002)).toBe('excellent');
    expect(gradeByPointLoss(0.02)).toBe('okay');
    expect(gradeByPointLoss(0.05)).toBe('inaccuracy');
    expect(gradeByPointLoss(0.1)).toBe('mistake');
    expect(gradeByPointLoss(0.249)).toBe('mistake');
    expect(gradeByPointLoss(0.25)).toBe('blunder');
    expect(gradeByPointLoss(1)).toBe('blunder');
  });

  it('reports point loss and EP from the mover perspective', () => {
    const r = classifyMove(facts({ mover: 'b' }), { best: cp(0), after: cp(200) });
    expect(r.epBefore).toBeCloseTo(0.5, 10);
    expect(r.epAfter).toBeCloseTo(0.287, 3);
    expect(r.pointLoss).toBeCloseTo(0.213, 3);
  });
});

describe('big leads', () => {
  // From my game against affanlnwza: Chess.com called all of these fine.
  it('a small slip while winning big is not an error', () => {
    expect(label({ mover: 'b' }, { best: cp(-692), after: cp(-507) })).toBe('okay');
    expect(label({}, { best: cp(-460), after: cp(-614) })).toBe('okay');
  });
  it('throwing the lead away still is', () => {
    expect(label({ mover: 'b' }, { best: cp(-622), after: cp(-57) })).toBe('blunder');
  });
});

describe('decision order', () => {
  const blunderEvals = { best: cp(0), after: cp(-900) };

  it('only legal move -> Forced, even if it loses', () => {
    expect(label({ legalMoves: 1 }, blunderEvals)).toBe('forced');
  });

  it('book position -> Theory', () => {
    expect(label({ isTheory: true }, blunderEvals)).toBe('theory');
  });

  it('Forced beats Theory', () => {
    expect(label({ legalMoves: 1, isTheory: true }, blunderEvals)).toBe('forced');
  });

  it('delivering checkmate -> Best even if a faster mate existed', () => {
    expect(label({ deliversMate: true }, { best: mate(1, 'w'), after: mate(0, 'w') })).toBe('best');
  });

  it('engine top move -> Best even if the eval after dropped (depth noise)', () => {
    expect(label({ isEngineTop: true }, { best: cp(0), after: cp(-60) })).toBe('best');
  });
});

describe('mate rules', () => {
  describe('winning mate turned into a losing mate', () => {
    it('new mate within 3 moves -> Blunder', () => {
      expect(label({}, { best: mate(3, 'w'), after: mate(2, 'b') })).toBe('blunder');
      expect(label({}, { best: mate(3, 'w'), after: mate(3, 'b') })).toBe('blunder');
    });
    it('new mate more than 3 moves away -> Mistake', () => {
      expect(label({}, { best: mate(3, 'w'), after: mate(4, 'b') })).toBe('mistake');
    });
    it('works for Black', () => {
      expect(label({ mover: 'b' }, { best: mate(2, 'b'), after: mate(1, 'w') })).toBe('blunder');
    });
  });

  describe('forced mate lost, only a centipawn eval left', () => {
    it.each([
      [900, 'excellent'],
      [800, 'excellent'],
      [500, 'okay'],
      [400, 'okay'],
      [250, 'inaccuracy'],
      [200, 'inaccuracy'],
      [50, 'mistake'],
      [0, 'mistake'],
      [-100, 'blunder'],
    ] as const)('mate -> %i cp is %s', (after, expected) => {
      expect(label({}, { best: mate(4, 'w'), after: cp(after) })).toBe(expected);
    });

    it('uses the mover perspective for Black', () => {
      expect(label({ mover: 'b' }, { best: mate(4, 'b'), after: cp(-900) })).toBe('excellent');
      expect(label({ mover: 'b' }, { best: mate(4, 'b'), after: cp(100) })).toBe('blunder');
    });
  });

  describe('walked into a forced mate', () => {
    it.each([
      [1, 'blunder'],
      [2, 'blunder'],
      [3, 'mistake'],
      [5, 'mistake'],
      [6, 'inaccuracy'],
      [12, 'inaccuracy'],
    ] as const)('getting mated in %i is %s', (moves, expected) => {
      expect(label({}, { best: cp(150), after: mate(moves, 'b') })).toBe(expected);
    });
  });

  it('getting mated when already lost is not a new blunder', () => {
    expect(label({}, { best: cp(-1600), after: mate(2, 'b') })).toBe('excellent');
    expect(label({}, { best: cp(-489), after: mate(1, 'b') })).toBe('mistake');
  });

  describe('mate kept: graded by how much longer it got', () => {
    it.each([
      [3, 2, 'best'], //        on track (mate loss -1)
      [3, 1, 'best'], //        even faster
      [3, 3, 'excellent'], //   mate loss 0 while winning
      [3, 4, 'excellent'], //   mate loss 1
      [2, 4, 'okay'], //        mate loss 2
      [2, 8, 'okay'], //        mate loss 6
      [2, 9, 'inaccuracy'], //  mate loss 7
    ] as const)('White M%i -> M%i is %s', (from, to, expected) => {
      expect(label({}, { best: mate(from, 'w'), after: mate(to, 'w') })).toBe(expected);
    });

    it('works for Black', () => {
      expect(label({ mover: 'b' }, { best: mate(3, 'b'), after: mate(2, 'b') })).toBe('best');
      expect(label({ mover: 'b' }, { best: mate(2, 'b'), after: mate(5, 'b') })).toBe('okay');
    });

    it('defending side: holding out as long as possible is Best, speeding up the mate is not', () => {
      expect(label({}, { best: mate(3, 'b'), after: mate(3, 'b') })).toBe('best');
      expect(label({}, { best: mate(3, 'b'), after: mate(2, 'b') })).toBe('excellent');
    });
  });
});

describe('Critical', () => {
  // Best keeps +0.50 (EP .544); second best drops to -1.00 (EP .413): gap ≈ 0.13.
  const critical: MoveEvals = { best: cp(50), second: cp(-100), after: cp(45) };

  it('top move with a big gap to the second-best move -> Critical', () => {
    expect(label({ isEngineTop: true }, critical)).toBe('critical');
  });

  it('works for Black', () => {
    expect(label({ mover: 'b', isEngineTop: true }, { best: cp(-50), second: cp(100), after: cp(-45) })).toBe(
      'critical',
    );
  });

  it('small gap -> just Best', () => {
    expect(label({ isEngineTop: true }, { best: cp(50), second: cp(20), after: cp(50) })).toBe('best');
  });

  it('no second line -> just Best', () => {
    expect(label({ isEngineTop: true }, { best: cp(50), after: cp(50) })).toBe('best');
  });

  it('non-top move is never Critical', () => {
    expect(label({}, critical)).toBe('excellent');
  });

  it.each([
    ['just takes back in an even trade', { isEvenRecapture: true }],
    ['queen promotion', { isQueenPromotion: true }],
    ['captured an undefended piece', { capturedUndefended: true }],
  ] as const)('disqualified: %s', (_name, extra) => {
    expect(label({ isEngineTop: true, ...extra }, critical)).toBe('best');
  });

  it('disqualified: mover is losing', () => {
    expect(label({ isEngineTop: true }, { best: cp(-150), second: cp(-500), after: cp(-150) })).toBe('best');
  });

  it("the only good answer to a check counts, even a little behind (Chess.com on my 8...Be7)", () => {
    expect(label({ mover: 'b', isEngineTop: true, inCheckBefore: true }, { best: cp(92), second: cp(352), after: cp(92) })).toBe('critical');
  });

  it('disqualified: mover already has a forced mate', () => {
    expect(label({ isEngineTop: true }, { best: mate(3, 'w'), second: cp(100), after: mate(2, 'w') })).toBe('best');
  });

  it('disqualified: still winning by 700+ even with the second-best move', () => {
    // With this EP curve a 0.10 gap above +700 needs a mate for the best line,
    // so check the rule through isCritical directly with the forced-mate rule out of the way.
    expect(isCritical(facts({ isEngineTop: true }), { best: cp(5000), second: cp(700), after: cp(5000) })).toBe(false);
    expect(isCritical(facts({ isEngineTop: true }), { best: cp(5000), second: mate(9, 'w'), after: cp(5000) })).toBe(
      false,
    );
  });
});

describe('accuracy', () => {
  it('is ~100 for no loss, falls with the loss, and never leaves 0..100', () => {
    expect(moveAccuracy(cp(0), cp(0), 'w')).toBeCloseTo(99.99, 2);
    expect(moveAccuracy(cp(0), cp(-100), 'w')).toBeCloseTo(103.16 * Math.exp(-12 * (0.5 - 1 / (1 + Math.exp(0.2)))) - 3.17, 6);
    expect(moveAccuracy(cp(0), mate(2, 'b'), 'w')).toBe(0);
    expect(moveAccuracy(cp(0), cp(100), 'b')).toBeCloseTo(moveAccuracy(cp(0), cp(-100), 'w'), 10);
  });
  it("is the plain average, which is what matched Chess.com's recent reviews", () => {
    expect(gameAccuracy([100, 100, 100, 0])).toBe(75);
    expect(gameAccuracy([])).toBeUndefined();
  });
});

describe('Miss', () => {
  const miss = (best: Score, after: Score, theirs: 'mistake' | 'blunder' | 'miss' | 'best', mover: Side = 'w') =>
    isMiss(classifyMove(facts({ mover }), { best, after }), { best, after }, mover, theirs);
  it('giving back an advantage they just handed you, even if you end up losing', () => {
    expect(miss(cp(317), cp(48), 'blunder')).toBe(true);
    expect(miss(cp(545), cp(-673), 'mistake')).toBe(true);
    expect(miss(cp(-240), cp(4), 'mistake', 'b')).toBe(true);
  });
  it('not a Miss: they gave you nothing, you were not better, or they had just missed too', () => {
    expect(miss(cp(231), cp(-72), 'best')).toBe(false);
    expect(miss(cp(-38), cp(-700), 'blunder')).toBe(false);
    expect(miss(cp(362), cp(-88), 'miss')).toBe(false);
  });
  it('letting a short forced mate slip', () => {
    expect(miss(mate(2, 'w'), cp(763), 'best')).toBe(true);
    expect(miss(mate(12, 'w'), cp(477), 'best')).toBe(false);
    expect(miss(mate(2, 'w'), mate(4, 'w'), 'best')).toBe(false);
  });
});
