import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadAnalyzedGames, type AnalyzedGame } from '../analysis/analyzedGames';
import { THEMES, themesOf, uncheckedCount, type Theme } from '../analysis/coach/themes';
import type { GamePhase } from '../analysis/phase';
import { colorOf } from '../analysis/puzzles';
import { aggregateTrends, gameTrend, type GameTrend } from '../analysis/trends';
import type { GameMeta } from '../game/types';
import { matchesTime, type TimeFilter } from '../game/timeFilter';
import { loadMyNames, loadPref, PREF_TRENDS_TIME, savePref } from '../lib/prefs';
import { TimeSelect } from './TimeSelect';
import { useBatchAnalysis } from './useBatchAnalysis';

interface Props {
  /** Games loaded on the games screen (newest first), for batch analysis. */
  loadedGames: GameMeta[];
  onBack: () => void;
  /** Opens a game, at a position index if given. */
  onOpenGame: (meta: GameMeta, index?: number) => void;
}

const BATCH_SIZES = [10, 20, 50];
const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const pct = (x: number | undefined) => (x === undefined ? '–' : `${Math.round(x * 100)}%`);

/** Trends across your analyzed games, with batch analysis of recent ones. */
export function TrendsScreen({ loadedGames, onBack, onOpenGame }: Props) {
  const [games, setGames] = useState<AnalyzedGame[] | null>(null);
  const [size, setSize] = useState(20);

  const reload = useCallback(() => {
    void loadAnalyzedGames().then(setGames);
  }, []);
  useEffect(reload, [reload]);
  const batch = useBatchAnalysis(reload);

  // Only your own games count, from either site.
  const [names] = useState(loadMyNames);
  const [time, setTime] = useState<TimeFilter>(() => loadPref(PREF_TRENDS_TIME) || null);
  const all = useMemo(() => (games ?? []).filter((g) => g.game.meta.source !== 'fen' && colorOf(g.game.meta, names)), [games, names]);
  const mine = useMemo(() => all.filter((g) => matchesTime(g.game.meta, time)), [all, time]);
  /** Loaded and analyzed games together, each once, for the time control menu. */
  const known = useMemo(() => [...new Map([...loadedGames, ...all.map((g) => g.game.meta)].map((m) => [m.id, m])).values()], [loadedGames, all]);
  const rows = useMemo(() => mine.map((g) => gameTrend(g.game, g.review)), [mine]);
  const trends = useMemo(() => aggregateTrends(rows), [rows]);
  const sided = useMemo(() => mine.map((data) => ({ data, side: colorOf(data.game.meta, names) === 'white' ? ('w' as const) : ('b' as const) })), [mine, names]);
  const themes = useMemo(() => themesOf(sided), [sided]);
  const unchecked = useMemo(() => uncheckedCount(sided), [sided]);
  /** Analyzed games whose costly moves have all been double-checked. */
  const doneIds = useMemo(() => new Set(sided.filter((x) => uncheckedCount([x]) === 0).map((x) => x.data.game.meta.id)), [sided]);
  const metaById = useMemo(() => new Map(mine.map((g) => [g.game.meta.id, g.game.meta])), [mine]);

  const toAnalyze = loadedGames.filter((m) => matchesTime(m, time)).slice(0, size);
  const missing = toAnalyze.filter((m) => !metaById.has(m.id)).length;
  const toCheck = toAnalyze.filter((m) => metaById.has(m.id) && !doneIds.has(m.id)).length;
  const minutes = Math.ceil(missing * 2 + toCheck * 1.25);

  return (
    <main className="trends">
      <header className="review-header">
        <button className="secondary" onClick={onBack} aria-label="Back to games">
          ← Games
        </button>
        <div className="review-title">
          <strong>📈 Trends</strong>
          <span className="muted small">
            {trends.games} analyzed game{trends.games === 1 ? '' : 's'}
            {` · ${names.join(' + ')}`}
          </span>
        </div>
      </header>

      <div className="filters trends-filter">
        <TimeSelect
          games={known}
          value={time}
          onChange={(t) => {
            setTime(t);
            savePref(PREF_TRENDS_TIME, t ?? '');
          }}
        />
      </div>

      <section className="card batch">
        {loadedGames.length === 0 ? (
          <p className="muted small">Load your games on the games screen to analyze several at once.</p>
        ) : batch.status === 'running' ? (
          <div className="analysis-status">
            <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={batch.total} aria-valuenow={batch.game}>
              <div
                className="progress-fill"
                style={{ width: `${Math.round(((batch.game - 1 + (batch.moves ? batch.move / batch.moves : 0)) / batch.total) * 100)}%` }}
              />
            </div>
            <span className="small muted progress-text">
              Game {batch.game} of {batch.total}
              {batch.moves ? ` · ${batch.checking ? 'double-checking ' : ''}${batch.move}/${batch.moves}` : ''}
            </span>
            <button className="secondary small-btn" onClick={batch.cancel}>
              Stop
            </button>
          </div>
        ) : (
          <div className="batch-row">
            <span className="small">
              Analyze my last{' '}
              <select value={size} onChange={(e) => setSize(Number(e.target.value))} aria-label="How many games">
                {BATCH_SIZES.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>{' '}
              games <span className="muted">({missing + toCheck === 0 ? 'all done' : `${[missing && `${missing} to analyze`, toCheck && `${toCheck} to double-check`].filter(Boolean).join(', ')}, about ${minutes} min`})</span>
            </span>
            <button className="small-btn" onClick={() => void batch.start(toAnalyze)} disabled={missing + toCheck === 0}>
              Analyze
            </button>
            {batch.status === 'done' && <span className="muted small">✓ {batch.analyzed} new</span>}
          </div>
        )}
        <p className="muted small batch-note">Runs one game after another while this screen is open. You can keep reading the trends as they fill in.</p>
      </section>

      {games === null ? (
        <p className="muted">Loading your analyzed games…</p>
      ) : trends.games === 0 ? (
        <div className="card">
          <p>{all.length > 0 ? 'No analyzed games at this time control yet.' : 'No analyzed games yet.'}</p>
          <p className="muted small">Analyze a batch above, or open games from the list; each analyzed game adds to your trends.</p>
        </div>
      ) : (
        <div className="trends-grid">
          <section className="card stat-tiles">
            <Stat label="Average accuracy" value={trends.averageAccuracy?.toFixed(1) ?? '–'} />
            <Stat label="Record" value={`${trends.record.wins}-${trends.record.draws}-${trends.record.losses}`} sub="W-D-L" />
            <Stat label="Blunders per game" value={trends.blundersPerGame.toFixed(1)} sub={`${trends.mistakesPerGame.toFixed(1)} mistakes`} />
            <Stat
              label="Errors in time trouble"
              value={pct(trends.timeTroubleShare)}
              sub={trends.rushedShare !== undefined ? `${pct(trends.rushedShare)} played in under 3s` : 'no clock data'}
            />
          </section>

          <section className="card work-on">
            <h2>What to work on</h2>
            {unchecked > 0 && (
              <p className="muted small">
                {unchecked} costly move{unchecked === 1 ? " isn't" : "s aren't"} counted here yet, because the coach hasn't double-checked {unchecked === 1 ? 'it' : 'them'}. Press Analyze above to do that.
              </p>
            )}
            <WorkOn themes={themes} games={trends.games} onOpen={onOpenGame} />
          </section>

          <section className="card">
            <h2>Accuracy over time</h2>
            <AccuracyChart rows={trends.timeline} onOpen={(id) => { const m = metaById.get(id); if (m) onOpenGame(m); }} />
          </section>

          <section className="card">
            <h2>Where your errors happen</h2>
            <p className="muted small">Your inaccuracies, mistakes and blunders per game, by phase.</p>
            <PhaseBars perGame={trends.errorsPerGameByPhase} />
          </section>

          <section className="card">
            <h2>Openings</h2>
            <table className="openings-table">
              <thead>
                <tr>
                  <th>Opening</th>
                  <th className="num">Games</th>
                  <th className="num">W-D-L</th>
                  <th className="num">Score</th>
                  <th className="num">Accuracy</th>
                </tr>
              </thead>
              <tbody>
                {trends.openings.slice(0, 10).map((o) => (
                  <tr key={o.opening}>
                    <td>{o.opening}</td>
                    <td className="num">{o.games}</td>
                    <td className="num">
                      {o.wins}-{o.draws}-{o.losses}
                    </td>
                    <td className="num">{Math.round(o.score * 100)}%</td>
                    <td className="num">{o.averageAccuracy?.toFixed(1) ?? '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

        </div>
      )}
    </main>
  );
}

/** Your costliest patterns, worst first, with your own games as examples. */
function WorkOn({ themes, games, onOpen }: { themes: Theme[]; games: number; onOpen: (meta: GameMeta, index: number) => void }) {
  const known = themes.filter((t) => t.id !== 'unclear');
  const unclear = themes.find((t) => t.id === 'unclear');
  const top = known.slice(0, 6);
  if (!top.length) return <p className="muted small">No costly patterns yet.</p>;
  const max = top[0]!.lost;
  return (
    <>
      <p className="muted small">Ranked by how much winning chance each pattern cost you. Click an example to see it on the board.</p>
      <ol className="themes">
        {top.map((t) => (
          <li key={t.id} className={`theme ${t.group}`}>
            <div className="theme-head">
              <strong>{THEMES[t.id].name}</strong>
              <span className="muted small">
                {t.count} time{t.count === 1 ? '' : 's'} in {t.games} of {games} game{games === 1 ? '' : 's'}
              </span>
            </div>
            <div className="phase-track">
              <div className="phase-fill" style={{ width: `${(t.lost / max) * 100}%` }} />
            </div>
            <p className="small">{THEMES[t.id].tip}</p>
            <p className="theme-examples">
              {t.examples.slice(0, 3).map((x) => (
                <button key={x.meta.id + x.ply} className="secondary small-btn" title={x.text} onClick={() => onOpen(x.meta, x.ply)}>
                  {x.san}
                  {x.meta.date ? ` · ${dateFmt.format(x.meta.date)}` : ''}
                </button>
              ))}
            </p>
          </li>
        ))}
      </ol>
      {unclear && (
        <p className="muted small">
          {unclear.count} more costly move{unclear.count === 1 ? '' : 's'} didn't fit a pattern the coach knows.
        </p>
      )}
    </>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="stat">
      <span className="stat-label muted small">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="muted small">{sub}</span>}
    </div>
  );
}

const PHASES: { key: GamePhase; label: string }[] = [
  { key: 'opening', label: 'Opening' },
  { key: 'middlegame', label: 'Middlegame' },
  { key: 'endgame', label: 'Endgame' },
];

function PhaseBars({ perGame }: { perGame: Record<GamePhase, number> }) {
  const max = Math.max(0.5, ...PHASES.map((p) => perGame[p.key]));
  return (
    <div className="phase-bars">
      {PHASES.map((p) => (
        <div key={p.key} className="phase-row">
          <span className="phase-label small">{p.label}</span>
          <div className="phase-track">
            <div className="phase-fill" style={{ width: `${(perGame[p.key] / max) * 100}%` }} />
          </div>
          <span className="phase-value small">{perGame[p.key].toFixed(1)}</span>
        </div>
      ))}
    </div>
  );
}

const W = 600;
const H = 180;
const PAD = { l: 34, r: 10, t: 10, b: 20 };
const OUTCOME_LABEL = { win: 'Win', loss: 'Loss', draw: 'Draw', unknown: 'Unknown' } as const;

/** Your accuracy per game, oldest to newest; dots show the result. Hover for details, click to open. */
function AccuracyChart({ rows, onOpen }: { rows: GameTrend[]; onOpen: (gameId: string) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = rows.flatMap((r, i) => (r.accuracy !== undefined ? [{ r, i, acc: r.accuracy }] : []));
  if (pts.length < 2) return <p className="muted small">Analyze a few more games to see a trend.</p>;
  const lo = Math.max(0, Math.floor(Math.min(...pts.map((p) => p.acc)) / 10) * 10 - 10);
  const x = (i: number) => PAD.l + (rows.length === 1 ? 0 : (i / (rows.length - 1)) * (W - PAD.l - PAD.r));
  const y = (acc: number) => PAD.t + (1 - (acc - lo) / (100 - lo)) * (H - PAD.t - PAD.b);
  const path = pts.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.acc).toFixed(1)}`).join(' ');
  const ticks = [lo, Math.round((lo + 100) / 2), 100];
  const shown = hover !== null ? pts[hover] : undefined;

  return (
    <div className="acc-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your accuracy per game over time">
        {ticks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} />
            <text className="tick" x={PAD.l - 6} y={y(t) + 4} textAnchor="end">
              {t}
            </text>
          </g>
        ))}
        <path className="acc-line" d={path} />
        {pts.map((p, k) => (
          <circle
            key={p.r.gameId}
            className={`acc-dot ${p.r.outcome}`}
            cx={x(p.i)}
            cy={y(p.acc)}
            r={hover === k ? 7 : 5}
            onMouseEnter={() => setHover(k)}
            onMouseLeave={() => setHover(null)}
            onClick={() => onOpen(p.r.gameId)}
          >
            <title>
              {`${p.r.date ? dateFmt.format(p.r.date) + ' · ' : ''}${OUTCOME_LABEL[p.r.outcome]} · accuracy ${p.acc.toFixed(1)}${p.r.opening ? ' · ' + p.r.opening : ''}`}
            </title>
          </circle>
        ))}
      </svg>
      <div className="acc-legend small">
        <span>
          <i className="dot win" /> Win
        </span>
        <span>
          <i className="dot draw" /> Draw
        </span>
        <span>
          <i className="dot loss" /> Loss
        </span>
        <span className="muted">
          {shown
            ? `${shown.r.date ? dateFmt.format(shown.r.date) + ' · ' : ''}${OUTCOME_LABEL[shown.r.outcome]} · ${shown.acc.toFixed(1)}${shown.r.opening ? ' · ' + shown.r.opening : ''} · click to open`
            : 'Hover a dot for details; click to open the game'}
        </span>
      </div>
    </div>
  );
}
