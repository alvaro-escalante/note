import { useEffect, useState } from 'react';
import {
  markSeen,
  readSeen,
  startupAction,
  usedBefore,
} from '../../features/whats-new/releases.js';
import { loadWhatsNew } from '../lazy-views.js';

/**
 * Whether the What's new window is open. The first launch after a release
 * opens it once startup settles; a fresh install only marks it seen.
 */
export const useWhatsNewOnStartup = () => {
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  // Read before this device remembers a view: a fresh install has none.
  const [firstRun] = useState(() => readSeen() === null && !usedBefore());
  useEffect(() => {
    if (import.meta.env.MODE === 'test') return;
    // After startup settles: the first launch after a release shows its notes.
    const timer = window.setTimeout(() => {
      void loadWhatsNew()
        .then(({ latestVersion }) => {
          const action = startupAction(latestVersion, readSeen(), firstRun);
          if (action === 'show') setWhatsNewOpen(true);
          else if (action === 'mark' && latestVersion) markSeen(latestVersion);
        })
        .catch(() => undefined);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [firstRun]);
  return [whatsNewOpen, setWhatsNewOpen] as const;
};
