import { loadAnalyzedGames, type AnalyzedGame } from '../analyzedGames';
import { colorOf } from '../puzzles';
import { coachGame, type NoteId } from './coach';

/** Where a pattern showed up: one entry per costly move. */
export interface HabitHit {
  gameId: string;
  date?: number;
}
export type Habits = Partial<Record<string, HabitHit[]>>;

/** The same slip under two names counts as one habit. */
export const habitOf = (id: NoteId): NoteId => (id === 'allowed-free-piece' || id === 'allowed-exchange' ? 'hung' : id);

const WINDOW_DAYS = 30;

/** Counts double-checked patterns in your games. Works in small bites so the screen stays responsive. */
export async function countHabits(games: AnalyzedGame[], names: string[], alive: () => boolean = () => true): Promise<Habits> {
  const out: Habits = {};
  for (const d of games) {
    const c = colorOf(d.game.meta, names);
    if (!c || d.game.meta.source === 'fen') continue;
    if (!alive()) return out;
    for (const m of coachGame(d.game, d.review, d.evals, d.deep, c === 'white' ? 'w' : 'b')) {
      const id = m.notes[0]?.id;
      if (id && id !== 'unclear') (out[habitOf(id)] ??= []).push({ gameId: d.game.meta.id, date: d.game.meta.date });
    }
    await new Promise((r) => setTimeout(r));
  }
  return out;
}

export const loadHabits = async (names: string[], alive?: () => boolean) => countHabits(await loadAnalyzedGames(), names, alive);

/** "This also came up in 3 other games this past month", or null when it isn't a pattern yet. */
export function habitNote(habits: Habits | null, id: NoteId, gameId: string, now = Date.now()): string | null {
  const hits = (habits?.[habitOf(id)] ?? []).filter((h) => h.gameId !== gameId);
  const recent = hits.filter((h) => h.date !== undefined && now - h.date < WINDOW_DAYS * 864e5);
  const pick = new Set(recent.map((h) => h.gameId)).size >= 2 ? recent : hits;
  const n = new Set(pick.map((h) => h.gameId)).size;
  if (n < 2) return null;
  return `A habit to watch: this also cost you in ${n} other games${pick === recent ? ' in the past month' : ''}.`;
}
