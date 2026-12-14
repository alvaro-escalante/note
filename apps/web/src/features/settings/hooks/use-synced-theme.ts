import { useEffect } from 'react';
import { isTheme, keepTheme, readTheme } from '../theme.js';

/** Applies the theme chosen on another device once the settings sync. */
export const useSyncedTheme = (synced: unknown) => {
  useEffect(() => {
    if (isTheme(synced) && synced !== readTheme()) keepTheme(synced);
  }, [synced]);
};
