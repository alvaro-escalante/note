import { useEffect, useState } from 'react';
import type { DesktopUpdate } from '../../../../../desktop/src/shared/contract.js';
import { desktop } from '../../../platform/desktop.js';

/** The Mac app's update state, kept current as the main process sends it. */
export const useDesktopUpdate = () => {
  const [update, setUpdate] = useState<DesktopUpdate>({ status: 'idle' });
  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let received = false;
    const unsubscribe = desktop.onUpdate((next) => {
      received = true;
      setUpdate(next);
    });
    void desktop.updateStatus().then(
      (next) => {
        if (active && !received) setUpdate(next);
      },
      (error: unknown) =>
        console.warn('Could not read desktop update status.', error),
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return update;
};

/** Opens when the app asks (menu, Settings or a notification click). */
export const useUpdateDialogOpen = () => {
  const [open, setOpen] = useState(false);
  useEffect(
    () =>
      desktop?.onCommand((command) => {
        if (command === 'updates') setOpen(true);
      }),
    [],
  );
  return [open, setOpen] as const;
};
