import { useSyncExternalStore } from 'react';
import { isPhoneLayout } from '../layout.js';

const query = '(max-width: 760px)';

const subscribe = (changed: () => void) => {
  const media = window.matchMedia?.(query);
  media?.addEventListener('change', changed);
  return () => media?.removeEventListener('change', changed);
};

/** Whether the window has the phone layout, updated as it resizes. */
export const usePhoneLayout = () =>
  useSyncExternalStore(subscribe, isPhoneLayout, () => false);
