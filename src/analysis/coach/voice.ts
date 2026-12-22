const SWAP: Record<string, string> = { you: 'they', your: 'their', they: 'you', their: 'your', them: 'you' };

/**
 * Notes are written to the player who made the move ("your knight", "lets them play"). When the
 * opponent made it, this turns the same note around so "you" is still the person reading.
 */
export function flipVoice(text: string): string {
  return text.replace(/\b(you|your|they|their|them)\b/gi, (w) => {
    const to = SWAP[w.toLowerCase()]!;
    return w[0] === w[0]!.toUpperCase() ? to[0]!.toUpperCase() + to.slice(1) : to;
  });
}

/** "Missed fork" as something the opponent did: "They missed a fork". Names that aren't actions stay as they are. */
export function theirName(name: string): string {
  return /^(Missed|Allowed|Left|Got|Lost|Let|Delayed|Moved|Avoided|Gave|Took|Loosened|Shut) /.test(name) ? `They ${name[0]!.toLowerCase()}${flipVoice(name.slice(1)).replace('yourself', 'themselves')}` : name;
}
