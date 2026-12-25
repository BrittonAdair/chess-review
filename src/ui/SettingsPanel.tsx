import { BUILD } from './UpdateBanner';
import { useEffect, useState } from 'react';
import { DEFAULT_MY_LICHESS, DEFAULT_MY_USERNAME, loadPref, PREF_MY_LICHESS, PREF_MY_USERNAME, savePref } from '../lib/prefs';

interface Props {
  /** `changed` is true when an account name was edited, so the games need reloading. */
  onClose: (changed: boolean) => void;
}

export function SettingsPanel({ onClose }: Props) {
  const [start] = useState(() => ({
    cc: loadPref(PREF_MY_USERNAME) ?? DEFAULT_MY_USERNAME,
    li: loadPref(PREF_MY_LICHESS) ?? DEFAULT_MY_LICHESS,
  }));
  const [cc, setCc] = useState(start.cc);
  const [li, setLi] = useState(start.li);

  const close = () => {
    const changed = cc.trim() !== start.cc.trim() || li.trim() !== start.li.trim();
    if (changed) {
      savePref(PREF_MY_USERNAME, cc.trim());
      savePref(PREF_MY_LICHESS, li.trim());
    }
    onClose(changed);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal card" role="dialog" aria-modal="true" aria-labelledby="settings-title" onClick={(e) => e.stopPropagation()}>
        <header className="modal-header">
          <h2 id="settings-title">Settings</h2>
          <button className="secondary small-btn" onClick={close} aria-label="Close settings">
            ✕
          </button>
        </header>
        <section className="settings-section">
          <h3>Your accounts</h3>
          <label className="account-row">
            <span>Chess.com</span>
            <input type="text" value={cc} spellCheck={false} autoCapitalize="none" onChange={(e) => setCc(e.target.value)} />
          </label>
          <label className="account-row">
            <span>Lichess</span>
            <input type="text" value={li} spellCheck={false} autoCapitalize="none" onChange={(e) => setLi(e.target.value)} />
          </label>
          <p className="muted small">Both load when the app opens. Clear a box to leave that site out. Only your own moves count in Train and Trends.</p>
        </section>
        <section className="settings-section">
          <h3>Version</h3>
          <p className="muted small">{new Date(BUILD).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </section>
      </div>
    </div>
  );
}
