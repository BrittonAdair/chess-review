import { outcomeFor, type GameMeta } from '../game/types';

interface Props {
  games: GameMeta[];
  onOpen: (meta: GameMeta) => void;
}

const OUTCOME_LABEL = { win: 'W', loss: 'L', draw: 'D', unknown: '?' } as const;

const dateFmt = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export function GameList({ games, onOpen }: Props) {
  return (
    <ul className="game-list">
      {games.map((g) => {
        const me = g.myColor === 'white' ? g.white : g.black;
        const opp = g.myColor === 'white' ? g.black : g.white;
        const outcome = outcomeFor(g.result, g.myColor);
        return (
          <li key={g.id}>
            <button className="game-row" onClick={() => onOpen(g)}>
              <span className={`badge ${outcome}`} title={g.resultDetail ?? outcome}>
                {OUTCOME_LABEL[outcome]}
              </span>
              <span className="game-main">
                <span className="game-opp">
                  <span className={`color-dot ${g.myColor}`} title={`You played ${g.myColor}`} />
                  vs {opp.name}
                  {opp.rating !== undefined && <span className="muted"> ({opp.rating})</span>}
                </span>
                <span className="game-sub muted">
                  {[
                    g.source === 'lichess' ? 'Lichess' : null,
                    g.timeControl,
                    me.rating !== undefined ? `you ${me.rating}` : null,
                    g.resultDetail,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="game-date muted">{g.date ? dateFmt.format(g.date) : ''}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
