import { useEffect, useMemo, useState } from 'react';
import { Chessboard } from 'react-chessboard';
import { loadOpeningBook, type OpeningBook } from '../analysis/openings';
import { tagOpening, type OpeningTag } from '../analysis/openingTag';
import { NO_FILTER, OTHER_OPENING, familyCounts, matches, record, type GameFilter } from '../game/gameFilter';
import type { Color, GameMeta } from '../game/types';
import { BoardErrorBoundary } from './BoardErrorBoundary';
import { GameList } from './GameList';
import { TimeSelect } from './TimeSelect';

interface Props {
  games: GameMeta[];
  onOpen: (meta: GameMeta) => void;
}

/** Tags are cached per game id, so loading older months only tags the new games. */
const tagCache = new Map<string, OpeningTag | null>();

/** The game list with opening / color / result filters and a preview board for the chosen opening. */
export function GameBrowser({ games, onOpen }: Props) {
  const [book, setBook] = useState<OpeningBook | null>(null);
  const [filter, setFilter] = useState<GameFilter>(NO_FILTER);

  useEffect(() => {
    void loadOpeningBook().then(setBook, () => undefined);
  }, []);

  const tags = useMemo(() => {
    const m = new Map<string, OpeningTag | null>();
    if (!book) return m;
    for (const g of games) {
      if (!tagCache.has(g.id)) tagCache.set(g.id, g.pgn ? tagOpening(g.pgn, book) : null);
      m.set(g.id, tagCache.get(g.id) ?? null);
    }
    return m;
  }, [games, book]);

  const families = useMemo(() => familyCounts(games, tags, filter), [games, tags, filter]);
  const shown = useMemo(() => games.filter((g) => matches(g, tags.get(g.id), filter)), [games, tags, filter]);
  const summary = record(shown);
  const filtered = filter.family !== null || filter.color !== null || filter.result !== null || filter.time !== null;
  // The preview lists every line of the family (ignoring the chosen line) so you can switch between them.
  const previewTags =
    filter.family && filter.family !== OTHER_OPENING
      ? games.filter((g) => matches(g, tags.get(g.id), filter, ['variation'])).map((g) => ({ g, tag: tags.get(g.id) }))
      : [];

  const set = (patch: Partial<GameFilter>) => setFilter((f) => ({ ...f, ...patch }));

  return (
    <>
      <div className="filters">
        <select
          value={filter.family ?? ''}
          onChange={(e) => set({ family: e.target.value || null, variation: null })}
          aria-label="Opening"
          disabled={!book}
        >
          <option value="">{book ? 'All openings' : 'Reading openings…'}</option>
          {families.map((f) => (
            <option key={f.family} value={f.family}>
              {f.family} ({f.count})
            </option>
          ))}
        </select>
        <select value={filter.color ?? ''} onChange={(e) => set({ color: (e.target.value || null) as Color | null })} aria-label="Your color">
          <option value="">Both colors</option>
          <option value="white">As White</option>
          <option value="black">As Black</option>
        </select>
        <select
          value={filter.result ?? ''}
          onChange={(e) => set({ result: (e.target.value || null) as GameFilter['result'] })}
          aria-label="Result"
        >
          <option value="">Any result</option>
          <option value="win">Wins</option>
          <option value="loss">Losses</option>
          <option value="draw">Draws</option>
        </select>
        <TimeSelect games={games} value={filter.time} onChange={(time) => set({ time })} />
        {filtered && (
          <button className="link-button small" onClick={() => setFilter(NO_FILTER)}>
            Clear
          </button>
        )}
      </div>
      <p className="filter-summary small muted">
        {summary.games} game{summary.games === 1 ? '' : 's'}
        {summary.games > 0 && ` · ${summary.wins}-${summary.draws}-${summary.losses}`}
        {summary.score !== undefined && ` · ${Math.round(summary.score * 100)}%`}
        {filtered && ` of ${games.length}`}
        {filter.variation && (
          <>
            {' · '}
            <span className="filter-line">{filter.variation.split(':')[1]?.trim() ?? filter.variation}</span>
          </>
        )}
      </p>

      <div className={previewTags.length ? 'browser with-preview' : 'browser'}>
        <div className="browser-list">
          {shown.length ? <GameList games={shown} onOpen={onOpen} /> : <p className="muted small">No games match these filters.</p>}
        </div>
        {previewTags.length > 0 && (
          <OpeningPreview
            family={filter.family!}
            items={previewTags}
            selected={filter.variation}
            onSelect={(variation) => set({ variation })}
          />
        )}
      </div>
    </>
  );
}

interface Variation {
  tag: OpeningTag;
  games: GameMeta[];
}

interface PreviewProps {
  family: string;
  items: { g: GameMeta; tag: OpeningTag | null | undefined }[];
  /** The line the list is filtered to, or null for all lines. */
  selected: string | null;
  onSelect: (variation: string | null) => void;
}

/**
 * A board showing the chosen opening: the selected line (or your most common one), with chips
 * that filter the game list to one line. Clicking the selected chip again shows all lines.
 */
function OpeningPreview({ family, items, selected, onSelect }: PreviewProps) {
  const variations = useMemo(() => {
    const byName = new Map<string, Variation>();
    for (const { g, tag } of items) {
      if (!tag) continue;
      const v = byName.get(tag.name);
      if (v) v.games.push(g);
      else byName.set(tag.name, { tag, games: [g] });
    }
    return [...byName.values()].sort((a, b) => b.games.length - a.games.length);
  }, [items]);
  const top = variations.slice(0, 6);
  // Keep the selected line visible among the chips even if it isn't one of the most played.
  const chosen = selected ? variations.find((x) => x.tag.name === selected) : undefined;
  const chips = chosen && !top.includes(chosen) ? [...top.slice(0, 5), chosen] : top;
  const all = items.filter((i) => i.tag).length;

  const v = chosen ?? variations[0];
  if (!v) return null;
  const whiteGames = v.games.filter((g) => g.myColor === 'white').length;
  const orientation: Color = whiteGames >= v.games.length - whiteGames ? 'white' : 'black';
  const r = record(v.games);
  const movesText = v.tag.moves
    .map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${m}` : m))
    .join(' ');

  return (
    <aside className="opening-preview card-inset" aria-label={`${family} preview`}>
      <strong className="preview-title">{v.tag.name}</strong>
      <div className="preview-board">
        <BoardErrorBoundary resetKey={v.tag.fen}>
          <Chessboard
            options={{
              id: 'opening-preview',
              position: v.tag.fen,
              boardOrientation: orientation,
              allowDragging: false,
              allowDrawingArrows: false,
              showNotation: false,
              arrows: [{ startSquare: v.tag.lastMove.from, endSquare: v.tag.lastMove.to, color: 'rgba(70, 160, 50, 0.85)' }],
            }}
          />
        </BoardErrorBoundary>
      </div>
      <p className="preview-moves small">{movesText}</p>
      <p className="muted small">
        {r.games} of your games · {r.wins}-{r.draws}-{r.losses}
        {r.score !== undefined && ` · ${Math.round(r.score * 100)}%`}
      </p>
      {variations.length > 1 && (
        <div className="preview-chips" role="group" aria-label="Filter by line">
          <button className={`small-btn ${selected === null ? '' : 'secondary'}`} onClick={() => onSelect(null)}>
            All lines ({all})
          </button>
          {chips.map((x) => (
            <button
              key={x.tag.name}
              className={`small-btn ${x.tag.name === selected ? '' : 'secondary'}`}
              aria-pressed={x.tag.name === selected}
              onClick={() => onSelect(x.tag.name === selected ? null : x.tag.name)}
              title={`Show only games that reached ${x.tag.name}`}
            >
              {x.tag.name.includes(':') ? x.tag.name.split(':')[1]!.trim() : 'Main line'} ({x.games.length})
            </button>
          ))}
        </div>
      )}
    </aside>
  );
}
