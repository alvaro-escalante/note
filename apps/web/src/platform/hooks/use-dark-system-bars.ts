import { useEffect } from 'react';
import { setDarkSystemBars } from '../system-bars.js';

/** Light bar icons while a dark screen (the sign-in) is shown. */
export const useDarkSystemBars = (active = true) => {
  useEffect(() => {
    if (!active) return;
    setDarkSystemBars(true);
    return () => setDarkSystemBars(false);
  }, [active]);
};
