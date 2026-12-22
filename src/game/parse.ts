import { Chess, validateFen } from 'chess.js';
import { parseClock, parseTimeControl, type TimeControl } from './clock';
import type { Color, GameMeta, GameResult, ParsedGame, Ply } from './types';

export class ParseError extends Error {}

/** Replays a game's PGN (or loads its FEN) into a list of plies with FENs. */
export function parseGame(meta: GameMeta): ParsedGame {
  if (meta.source === 'fen') {
    if (!meta.fen) throw new ParseError('Missing FEN.');
    return { meta, startFen: meta.fen, plies: [] };
  }
  if (!meta.pgn) throw new ParseError('Missing PGN.');

  const chess = new Chess();
  try {
    chess.loadPgn(meta.pgn);
  } catch (e) {
    throw new ParseError(`Could not read PGN: ${(e as Error).message}`);
  }
  const history = chess.history({ verbose: true });
  const startFen = history[0]?.before ?? chess.fen();
  const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]));
  const timeControl = parseTimeControl(chess.getHeaders().TimeControl) ?? undefined;
  const plies: Ply[] = history.map((m, i) => ({
    ply: i + 1,
    moveNumber: Number(m.before.split(' ')[5] ?? 1),
    color: m.color,
    san: m.san,
    from: m.from,
    to: m.to,
    uci: m.from + m.to + (m.promotion ?? ''),
    captured: m.captured,
    promotion: m.promotion,
    fenBefore: m.before,
    fenAfter: m.after,
    clock: parseClock(comments.get(m.after)),
  }));
  addTimeSpent(plies, timeControl);
  return { meta, startFen, plies, ...(timeControl ? { timeControl } : {}) };
}

/** Time spent per move: the mover's previous clock (or the starting time) + increment - clock now. */
function addTimeSpent(plies: Ply[], tc: TimeControl | undefined) {
  const last: Record<'w' | 'b', number | undefined> = { w: tc?.base, b: tc?.base };
  for (const p of plies) {
    const before = last[p.color];
    if (p.clock !== undefined && before !== undefined) {
      p.timeSpent = Math.max(0, Math.round((before + (tc?.increment ?? 0) - p.clock) * 10) / 10);
    }
    if (p.clock !== undefined) last[p.color] = p.clock;
  }
}

/** FEN of the position after `index` plies (0 = starting position). */
export function fenAt(game: ParsedGame, index: number): string {
  if (index <= 0) return game.startFen;
  return game.plies[Math.min(index, game.plies.length) - 1]?.fenAfter ?? game.startFen;
}

/**
 * Builds game metadata from text pasted by the user: either a single FEN or a PGN.
 * If the PGN has several games, only the first one is used.
 */
export function metaFromPastedText(text: string, username?: string): GameMeta {
  const trimmed = text.trim();
  if (!trimmed) throw new ParseError('Paste a PGN or a FEN first.');

  if (!trimmed.includes('\n') && validateFen(trimmed).ok) {
    const sideToMove = trimmed.split(/\s+/)[1] === 'b' ? 'black' : 'white';
    return {
      id: `fen-${hash(trimmed)}`,
      source: 'fen',
      white: { name: 'White' },
      black: { name: 'Black' },
      result: '*',
      myColor: sideToMove,
      fen: trimmed,
    };
  }

  const pgn = firstGame(trimmed);
  const chess = new Chess();
  try {
    chess.loadPgn(pgn);
  } catch (e) {
    const looksLikeFen = /^[1-8pnbrqkPNBRQK/]+\s+[wb]\b/.test(trimmed);
    throw new ParseError(
      looksLikeFen
        ? `That FEN is not valid: ${validateFen(trimmed).error ?? 'unknown error'}`
        : `Could not read that as PGN or FEN: ${(e as Error).message}`,
    );
  }
  const h = chess.getHeaders();
  const whiteName = h.White || 'White';
  const blackName = h.Black || 'Black';
  const me = username?.trim().toLowerCase();
  const myColor: Color = me && blackName.toLowerCase() === me ? 'black' : 'white';
  const result: GameResult = isResult(h.Result) ? h.Result : '*';
  return {
    id: `pgn-${hash(pgn)}`,
    source: 'pgn',
    white: { name: whiteName, rating: toNumber(h.WhiteElo) },
    black: { name: blackName, rating: toNumber(h.BlackElo) },
    result,
    resultDetail: h.Termination || undefined,
    timeControl: h.TimeControl || undefined,
    date: parsePgnDate(h.UTCDate || h.Date),
    myColor,
    url: h.Link || undefined,
    pgn,
  };
}

function firstGame(pgn: string): string {
  const starts = [...pgn.matchAll(/^\[Event /gm)].map((m) => m.index ?? 0);
  const second = starts[1];
  return second !== undefined ? pgn.slice(0, second).trim() : pgn;
}

function isResult(r: string | undefined): r is GameResult {
  return r === '1-0' || r === '0-1' || r === '1/2-1/2' || r === '*';
}

function toNumber(s: string | undefined): number | undefined {
  const n = Number(s);
  return s && Number.isFinite(n) ? n : undefined;
}

/** "2024.05.01" -> epoch ms (UTC). Unknown parts ("??") yield undefined. */
export function parsePgnDate(s: string | undefined): number | undefined {
  const m = s?.match(/^(\d{4})\.(\d{2})\.(\d{2})$/);
  if (!m) return undefined;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Small non-cryptographic string hash (FNV-1a) for stable ids. */
function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
