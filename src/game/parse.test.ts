import { describe, expect, it } from 'vitest';
import { ParseError, fenAt, metaFromPastedText, parseGame, parsePgnDate } from './parse';

// Chess.com-style PGN with clock comments.
const CHESSCOM_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.09.20"]
[White "alice"]
[Black "Bob"]
[Result "0-1"]
[WhiteElo "1500"]
[BlackElo "1480"]
[TimeControl "180+2"]
[Termination "Bob won by checkmate"]

1. f3 {[%clk 0:03:01.1]} 1... e5 {[%clk 0:03:01.0]} 2. g4 {[%clk 0:03:02.0]} 2... Qh4# {[%clk 0:03:01.9]} 0-1`;

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('metaFromPastedText', () => {
  it('reads a PGN, headers and my color from the username', () => {
    const meta = metaFromPastedText(CHESSCOM_PGN, 'bob');
    expect(meta.source).toBe('pgn');
    expect(meta.white).toEqual({ name: 'alice', rating: 1500 });
    expect(meta.black).toEqual({ name: 'Bob', rating: 1480 });
    expect(meta.result).toBe('0-1');
    expect(meta.myColor).toBe('black');
    expect(meta.date).toBe(Date.UTC(2026, 8, 20));
  });

  it('defaults to white when the username is not in the game', () => {
    expect(metaFromPastedText(CHESSCOM_PGN, 'carol').myColor).toBe('white');
  });

  it('reads a FEN and orients to the side to move', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const meta = metaFromPastedText(fen);
    expect(meta.source).toBe('fen');
    expect(meta.fen).toBe(fen);
    expect(meta.myColor).toBe('black');
  });

  it('accepts a bare move list without headers', () => {
    const meta = metaFromPastedText('1. e4 e5 2. Nf3 Nc6');
    expect(parseGame(meta).plies).toHaveLength(4);
  });

  it('only uses the first game of a multi-game PGN', () => {
    const two = `${CHESSCOM_PGN}\n\n[Event "Second"]\n\n1. d4 d5 *`;
    expect(parseGame(metaFromPastedText(two)).plies[0]?.san).toBe('f3');
  });

  it('rejects junk and invalid FENs with a readable error', () => {
    expect(() => metaFromPastedText('')).toThrow(ParseError);
    expect(() => metaFromPastedText('1. e4 e5 2. Ke3 Kxe3')).toThrow(ParseError);
    expect(() => metaFromPastedText('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN w KQkq - 0 1')).toThrow(
      /FEN is not valid/,
    );
  });
});

describe('clock data', () => {
  it('reads clocks and time spent per move from Chess.com comments', () => {
    const game = parseGame(metaFromPastedText(CHESSCOM_PGN));
    expect(game.timeControl).toEqual({ base: 180, increment: 2 });
    expect(game.plies.map((p) => p.clock)).toEqual([181.1, 181.0, 182.0, 181.9]);
    // 1. f3: 180 + 2 - 181.1 = 0.9s; 2. g4: 181.1 + 2 - 182.0 = 1.1s
    expect(game.plies.map((p) => p.timeSpent)).toEqual([0.9, 1, 1.1, 1.1]);
  });

  it('leaves clocks empty when the PGN has none', () => {
    const game = parseGame(metaFromPastedText('1. e4 e5'));
    expect(game.plies[0]!.clock).toBeUndefined();
    expect(game.timeControl).toBeUndefined();
  });
});

describe('parseGame', () => {
  it('produces plies with before/after FENs and move numbers', () => {
    const game = parseGame(metaFromPastedText(CHESSCOM_PGN));
    expect(game.startFen).toBe(START);
    expect(game.plies.map((p) => p.san)).toEqual(['f3', 'e5', 'g4', 'Qh4#']);
    expect(game.plies.map((p) => [p.moveNumber, p.color])).toEqual([
      [1, 'w'],
      [1, 'b'],
      [2, 'w'],
      [2, 'b'],
    ]);
    const mate = game.plies[3]!;
    expect(mate.from).toBe('d8');
    expect(mate.to).toBe('h4');
    expect(game.plies[1]!.fenBefore).toBe(game.plies[0]!.fenAfter);
  });

  it('respects a custom starting FEN in the PGN', () => {
    const pgn = `[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 b - - 0 40"]\n\n40... Kd7 41. e4 *`;
    const game = parseGame(metaFromPastedText(pgn));
    expect(game.startFen).toBe('4k3/8/8/8/8/8/4P3/4K3 b - - 0 40');
    expect(game.plies[0]).toMatchObject({ san: 'Kd7', moveNumber: 40, color: 'b' });
    expect(game.plies[1]).toMatchObject({ san: 'e4', moveNumber: 41, color: 'w' });
  });

  it('fenAt clamps to the game bounds', () => {
    const game = parseGame(metaFromPastedText(CHESSCOM_PGN));
    expect(fenAt(game, 0)).toBe(START);
    expect(fenAt(game, -3)).toBe(START);
    expect(fenAt(game, 99)).toBe(game.plies[3]!.fenAfter);
  });
});

describe('parsePgnDate', () => {
  it('handles known and unknown dates', () => {
    expect(parsePgnDate('2024.01.31')).toBe(Date.UTC(2024, 0, 31));
    expect(parsePgnDate('????.??.??')).toBeUndefined();
    expect(parsePgnDate(undefined)).toBeUndefined();
  });
});
