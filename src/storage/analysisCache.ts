import { dropOldSkips } from '../analysis/pass2';
import { createStore, del, get, getMany, keys, set, type UseStore } from 'idb-keyval';
import type { PositionEval } from '../analysis/score';
import type { GameMeta } from '../game/types';
import type { CourseProgress } from '../openings/srs';

/** Bump when the stored shape changes so old entries are ignored. */
const CACHE_VERSION = 1;

export interface CachedAnalysis {
  version: number;
  gameId: string;
  /** Kept so cached games can be reopened offline later. */
  meta: GameMeta;
  pass1Depth: number;
  positions: PositionEval[];
  savedAt: number;
}

let store: UseStore | null = null;
function db(): UseStore {
  store ??= createStore('chess-review', 'analyses');
  return store;
}

const key = (gameId: string) => `analysis:${gameId}`;

/** Returns a cached analysis at least `minDepth` deep, or undefined. Never throws. */
export async function loadAnalysis(gameId: string, minDepth: number): Promise<CachedAnalysis | undefined> {
  try {
    const rec = await get<CachedAnalysis>(key(gameId), db());
    if (!rec || rec.version !== CACHE_VERSION || rec.pass1Depth < minDepth) return undefined;
    return rec;
  } catch {
    return undefined;
  }
}

/** Saves a finished analysis. Failures (private mode, quota) are ignored; the app still works. */
export async function saveAnalysis(meta: GameMeta, pass1Depth: number, positions: PositionEval[]): Promise<void> {
  const rec: CachedAnalysis = {
    version: CACHE_VERSION,
    gameId: meta.id,
    meta,
    pass1Depth,
    positions,
    savedAt: Date.now(),
  };
  try {
    await set(key(meta.id), rec, db());
  } catch {
    /* ignore */
  }
}

/** Pass-2 (deep) results, keyed by position index. Saved after every position so it can resume. */
export interface CachedDeep {
  version: number;
  gameId: string;
  results: Record<number, PositionEval>;
  savedAt: number;
}

const deepKey = (gameId: string) => `deep:${gameId}`;

export async function loadDeep(gameId: string): Promise<Record<number, PositionEval>> {
  try {
    const rec = await get<CachedDeep>(deepKey(gameId), db());
    return rec && rec.version === CACHE_VERSION ? dropOldSkips(rec.results) : {};
  } catch {
    return {};
  }
}

export async function saveDeep(gameId: string, results: Record<number, PositionEval>): Promise<void> {
  try {
    await set(deepKey(gameId), { version: CACHE_VERSION, gameId, results, savedAt: Date.now() } satisfies CachedDeep, db());
  } catch {
    /* ignore */
  }
}

export async function clearDeep(gameId: string): Promise<void> {
  try {
    await del(deepKey(gameId), db());
  } catch {
    /* ignore */
  }
}

/** Every saved (finished) pass-1 analysis, with its deep results. Used by training and trends. */
export async function listAnalyses(): Promise<{ analysis: CachedAnalysis; deep: Record<number, PositionEval> }[]> {
  try {
    const all = await keys<string>(db());
    const ids = all.filter((k) => typeof k === 'string' && k.startsWith('analysis:')).map((k) => k.slice('analysis:'.length));
    const analyses = await getMany<CachedAnalysis>(ids.map(key), db());
    const deeps = await getMany<CachedDeep>(ids.map(deepKey), db());
    return analyses.flatMap((a, i) =>
      a && a.version === CACHE_VERSION
        ? [{ analysis: a, deep: deeps[i]?.version === CACHE_VERSION ? dropOldSkips(deeps[i]!.results) : {} }]
        : [],
    );
  } catch {
    return [];
  }
}

/** Training progress per puzzle id ("<gameId>:<ply>"). */
export interface PuzzleProgress {
  attempts: number;
  solved: boolean;
  lastSeen: number;
}

const TRAIN_KEY = 'train:progress';

export async function loadTrainProgress(): Promise<Record<string, PuzzleProgress>> {
  try {
    return (await get<Record<string, PuzzleProgress>>(TRAIN_KEY, db())) ?? {};
  } catch {
    return {};
  }
}

export async function saveTrainProgress(progress: Record<string, PuzzleProgress>): Promise<void> {
  try {
    await set(TRAIN_KEY, progress, db());
  } catch {
    /* ignore */
  }
}

/** Openings trainer: spaced-repetition state per course. */
const courseKey = (courseId: string) => `openings:progress:${courseId}`;

export async function loadCourseProgress(courseId: string): Promise<CourseProgress> {
  try {
    return (await get<CourseProgress>(courseKey(courseId), db())) ?? {};
  } catch {
    return {};
  }
}

export async function saveCourseProgress(courseId: string, progress: CourseProgress): Promise<void> {
  try {
    await set(courseKey(courseId), progress, db());
  } catch {
    /* ignore */
  }
}
