import { useCallback, useState } from 'react';
import { parseGame } from './game/parse';
import type { GameMeta, ParsedGame } from './game/types';
import { ImportScreen } from './ui/ImportScreen';
import { OpeningsScreen } from './ui/OpeningsScreen';
import { ReviewScreen } from './ui/ReviewScreen';
import { SettingsPanel } from './ui/SettingsPanel';
import { TrainScreen } from './ui/TrainScreen';
import { UpdateBanner } from './ui/UpdateBanner';
import { TrendsScreen } from './ui/TrendsScreen';
import { forgetAiSettings } from './lib/prefs';

forgetAiSettings();

export function App() {
  const [game, setGame] = useState<ParsedGame | null>(null);
  /** Position index to open the review at (e.g. a puzzle's move). */
  const [startIndex, setStartIndex] = useState(0);
  const [training, setTraining] = useState(false);
  const [openings, setOpenings] = useState(false);
  const [trends, setTrends] = useState<GameMeta[] | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  /** Bumped when your accounts change, so the games screen reloads them. */
  const [accounts, setAccounts] = useState(0);
  const openSettings = useCallback(() => setSettings(true), []);

  function open(meta: GameMeta, index = 0) {
    try {
      setGame(parseGame(meta));
      setStartIndex(index);
      setTraining(false);
      setTrends(null);
      setOpenError(null);
      window.scrollTo(0, 0);
    } catch (e) {
      setOpenError((e as Error).message);
    }
  }

  return (
    <div className="app">
      <UpdateBanner />
      {/* Import screen stays mounted so the loaded game list survives a round trip to a review. */}
      <div hidden={game !== null || training || openings || trends !== null}>
        <ImportScreen
          onOpen={open}
          openError={openError}
          onOpenSettings={openSettings}
          onOpenTraining={() => setTraining(true)}
          onOpenOpenings={() => setOpenings(true)}
          onOpenTrends={setTrends}
          accountsVersion={accounts}
        />
      </div>
      {trends && !game && (
        <TrendsScreen
          loadedGames={trends}
          onBack={() => setTrends(null)}
          onOpenGame={open}
        />
      )}
      {openings && !game && <OpeningsScreen onBack={() => setOpenings(false)} />}
      {training && !game && (
        <TrainScreen onBack={() => setTraining(false)} onOpenGame={open} />
      )}
      {game && (
        <ReviewScreen
          key={`${game.meta.id}:${startIndex}`}
          game={game}
          initialIndex={startIndex}
          onBack={() => setGame(null)}
          onOpenSettings={openSettings}
        />
      )}
      {settings && (
        <SettingsPanel
          onClose={(changed) => {
            setSettings(false);
            if (changed) setAccounts((n) => n + 1);
          }}
        />
      )}
    </div>
  );
}
