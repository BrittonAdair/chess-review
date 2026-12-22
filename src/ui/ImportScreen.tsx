import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { mergeFeeds, openFeed, SITE_NAME, type Account, type Feed, type Site } from '../game/library';
import { metaFromPastedText } from '../game/parse';
import type { GameMeta } from '../game/types';
import { loadMyAccounts } from '../lib/prefs';
import { GameBrowser } from './GameBrowser';

interface Props {
  onOpen: (meta: GameMeta) => void;
  openError: string | null;
  onOpenSettings: () => void;
  onOpenTraining: () => void;
  onOpenOpenings: () => void;
  /** Opens trends with your loaded games (for batch analysis). */
  onOpenTrends: (games: GameMeta[]) => void;
  /** Changes when your accounts were edited in Settings. */
  accountsVersion: number;
}

type SiteFilter = Site | 'all';

export function ImportScreen({ onOpen, openError, onOpenSettings, onOpenTraining, onOpenOpenings, onOpenTrends, accountsVersion }: Props) {
  /** Someone else's account being browsed, or null for your own. */
  const [guest, setGuest] = useState<Account | null>(null);
  const [mine, setMine] = useState<Feed[]>([]);
  const [theirs, setTheirs] = useState<Feed[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [site, setSite] = useState<SiteFilter>('all');
  const requestId = useRef(0);

  const feeds = guest ? theirs : mine;
  const games = useMemo(() => mergeFeeds(feeds), [feeds]);
  const shown = useMemo(() => (site === 'all' ? games : games.filter((g) => g.source === site)), [games, site]);
  const more = feeds.some((f) => f.older && (site === 'all' || f.account.site === site));

  const load = useCallback(async (accounts: Account[], set: (f: Feed[]) => void) => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    const next = await Promise.all(accounts.map(openFeed));
    if (id !== requestId.current) return;
    set(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    setGuest(null);
    setSite('all');
    void load(loadMyAccounts(), setMine);
  }, [load, accountsVersion]);

  async function loadOlder() {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const next = await Promise.all(feeds.map((f) => (f.older && (site === 'all' || f.account.site === site) ? f.older() : f)));
      if (id === requestId.current) (guest ? setTheirs : setMine)(next);
    } catch (e) {
      if (id === requestId.current) setError((e as Error).message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }

  const failed = feeds.filter((f) => f.error);

  return (
    <main className="import">
      <header className="import-header">
        <h1>Chess Review</h1>
        <span className="header-actions">
          <button className="secondary small-btn" onClick={onOpenTraining}>
            🎯 Train
          </button>
          <button className="secondary small-btn" onClick={onOpenOpenings}>
            📖 Openings
          </button>
          <button className="secondary small-btn" onClick={() => onOpenTrends(mergeFeeds(mine))}>
            📈 Trends
          </button>
          <button className="secondary small-btn" onClick={onOpenSettings} aria-label="Settings">
            ⚙ Settings
          </button>
        </span>
      </header>

      {(error || openError) && <p className="error">{error ?? openError}</p>}
      {failed.map((f) => (
        <p key={f.account.site} className="error">
          {SITE_NAME[f.account.site]} ({f.account.name}): {f.error}
        </p>
      ))}

      <section className="card">
        <div className="library-head">
          <h2>{guest ? `${guest.name}'s games` : 'My games'}</h2>
          {guest ? (
            <button className="link-button small" onClick={() => setGuest(null)}>
              Back to my games
            </button>
          ) : (
            feeds.length > 1 && (
              <span className="site-tabs" role="group" aria-label="Site">
                {(['all', 'chesscom', 'lichess'] as const).map((s) => (
                  <button key={s} className={`small-btn ${site === s ? '' : 'secondary'}`} aria-pressed={site === s} onClick={() => setSite(s)}>
                    {s === 'all' ? 'All' : SITE_NAME[s]}
                  </button>
                ))}
              </span>
            )
          )}
        </div>
        {games.length > 0 ? (
          <GameBrowser games={shown} onOpen={onOpen} />
        ) : (
          <p className="muted">{loading ? 'Loading games…' : 'No standard games found recently.'}</p>
        )}
        {more && games.length > 0 && (
          <button className="secondary full" onClick={() => void loadOlder()} disabled={loading}>
            {loading ? 'Loading…' : 'Load older games'}
          </button>
        )}
      </section>

      <OtherPlayer
        busy={loading}
        onLoad={(a) => {
          setGuest(a);
          setTheirs([]);
          setSite('all');
          void load([a], setTheirs);
        }}
      />
      <PasteGame onOpen={onOpen} />
    </main>
  );
}

function OtherPlayer({ busy, onLoad }: { busy: boolean; onLoad: (a: Account) => void }) {
  const [name, setName] = useState('');
  const [site, setSite] = useState<Site>('chesscom');
  return (
    <details className="card paste">
      <summary>Look up another player</summary>
      <form
        className="row-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onLoad({ site, name: name.trim() });
        }}
      >
        <select value={site} onChange={(e) => setSite(e.target.value as Site)} aria-label="Site">
          <option value="chesscom">Chess.com</option>
          <option value="lichess">Lichess</option>
        </select>
        <input type="text" placeholder="Username" aria-label="Username" autoCapitalize="none" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={busy || !name.trim()}>
          Load
        </button>
      </form>
    </details>
  );
}

function PasteGame({ onOpen }: { onOpen: (meta: GameMeta) => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  function submit(e: FormEvent) {
    e.preventDefault();
    try {
      const names = loadMyAccounts().map((a) => a.name.toLowerCase());
      const black = text.match(/\[Black "([^"]+)"\]/)?.[1];
      const meta = metaFromPastedText(text, black && names.includes(black.toLowerCase()) ? black : names[0]);
      setError(null);
      onOpen(meta);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <details className="card paste">
      <summary>Paste a PGN or FEN</summary>
      <form onSubmit={submit}>
        <textarea
          rows={6}
          aria-label="PGN or FEN"
          placeholder={'[Event "..."]\n1. e4 e5 2. Nf3 ...\n\nor a FEN like\nrnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'}
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
        />
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={!text.trim()}>
          Open
        </button>
      </form>
    </details>
  );
}
