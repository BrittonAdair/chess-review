import { formatClock, formatSpent, inTimeTrouble } from '../../game/clock';
import { outcomeFor, type ParsedGame } from '../../game/types';
import type { GameReview, MoveReview } from '../review';

/** Winning clearly: about four pawns up. */
const WINNING = 0.8;

const isBig = (m: MoveReview) => m.label === 'blunder' || m.label === 'mistake' || m.label === 'miss';

/** The story of the game for `me`, in up to three sentences: where it turned, and what the clock had to do with it. */
export function gameStory(game: ParsedGame, review: GameReview, me: 'w' | 'b'): string[] {
  const mine = game.plies.filter((p) => p.color === me);
  const rev = (ply: number) => review.moves[ply - 1];
  const result = outcomeFor(game.meta.result, me === 'w' ? 'white' : 'black');
  const out: string[] = [];
  const name = (p: { moveNumber: number; san: string }) => `${p.moveNumber}${me === 'w' ? '.' : '...'} ${p.san}`;

  // Where a win slipped: the last move that went from clearly winning to not.
  const slip = mine.filter((p) => { const m = rev(p.ply); return m && m.epBefore >= WINNING && m.epAfter < 0.6; }).pop();
  // Or, for a loss with no win in it, the move that cost the most.
  const worst = mine.map((p) => ({ p, m: rev(p.ply) })).filter((x) => x.m && isBig(x.m)).sort((a, b) => b.m!.pointLoss - a.m!.pointLoss)[0];
  if ((result === 'loss' || result === 'draw') && slip) out.push(`You were winning until ${name(slip)}.`);
  else if (result === 'loss' && worst) out.push(`${name(worst.p)} cost you the most.`);
  else if (result === 'win' && slip) out.push(`You won, but ${name(slip)} let the lead slip on the way.`);

  const tc = game.timeControl;
  const timed = tc ? mine.filter((p) => p.clock !== undefined && p.timeSpent !== undefined) : [];
  if (!tc || !timed.length) return out;

  const flagged = result === 'loss' && /time/i.test(game.meta.resultDetail ?? '');
  const big = timed.filter((p) => { const m = rev(p.ply); return m && isBig(m); });
  const low = big.filter((p) => inTimeTrouble(p.clock! + p.timeSpent!, tc));
  const clockStory = low.length >= 2 && low.length * 2 >= big.length;
  if (clockStory) {
    const most = Math.max(...low.map((p) => p.clock! + p.timeSpent!));
    out.push(`${low.length === big.length ? `All ${low.length}` : `${low.length} of your ${big.length}`} big errors came with ${formatClock(Math.ceil(most))} or less on your clock${flagged ? ', and then you ran out of time' : ''}.`);
  } else if (flagged) out.push('You ran out of time.');

  if (clockStory || flagged) {
    // Time spent while already winning, before the clock got low: that's what was affordable to save.
    const calm = timed.filter((p) => { const m = rev(p.ply); return m && m.epBefore >= WINNING && !inTimeTrouble(p.clock! + p.timeSpent!, tc); });
    const spent = calm.reduce((s, p) => s + p.timeSpent!, 0);
    if (calm.length >= 5 && spent >= tc.base * 0.25) out.push(`You used ${formatSpent(spent)} on ${calm.length} moves while already winning. Playing those faster is the easiest fix.`);
    else {
      const long = [...timed].sort((a, b) => b.timeSpent! - a.timeSpent!)[0]!;
      if (long.timeSpent! >= tc.base * 0.12) out.push(`Your longest think was ${formatSpent(long.timeSpent!)} on ${name(long)}.`);
    }
  }
  return out;
}
