import type { DesktopUpdate } from '../shared/contract.js';

export const desktopUpdates = (
  install: () => void,
  notify: (update: DesktopUpdate) => void,
) => {
  let state: DesktopUpdate = { status: 'idle' };
  const set = (next: DesktopUpdate) => {
    state = next;
    notify(next);
  };
  return {
    status: () => state,
    downloaded: (version: string) => {
      if (state.status === 'idle') set({ status: 'ready', version });
    },
    restart: () => {
      if (state.status !== 'ready')
        throw new Error('No desktop update is ready.');
      const { version } = state;
      set({ status: 'restarting', version });
      try {
        install();
      } catch (error) {
        set({ status: 'failed', version });
        throw error;
      }
    },
    failed: () => {
      if (state.status === 'restarting')
        set({ status: 'failed', version: state.version });
    },
    cancelled: () => {
      if (state.status === 'restarting')
        set({ status: 'ready', version: state.version });
    },
  };
};
