import { useEffect, useState } from 'react';

/** When this copy of the app was built. */
export const BUILD = __BUILD__;

/**
 * Phones often bring a Home Screen app back without reloading it, so it can stay on an old version
 * for days. This looks for a newer one each time the app comes back to the front, and offers it.
 */
export function UpdateBanner() {
  const [next, setNext] = useState<string | null>(null);
  useEffect(() => {
    const look = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const r = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
        const v = r.ok ? ((await r.json()) as { build?: string }).build : undefined;
        if (v && v > BUILD) setNext(v);
      } catch {
        // Offline, or running without a build: nothing to offer.
      }
    };
    void look();
    document.addEventListener('visibilitychange', look);
    const id = setInterval(look, 10 * 60_000);
    return () => {
      document.removeEventListener('visibilitychange', look);
      clearInterval(id);
    };
  }, []);
  if (!next) return null;
  return (
    <button
      className="update-banner"
      onClick={() => {
        // A new address, so no saved copy of the page can answer.
        const u = new URL(window.location.href);
        u.searchParams.set('v', next.replace(/\D/g, ''));
        window.location.replace(u.toString());
      }}
    >
      New version ready. Tap to update.
    </button>
  );
}
