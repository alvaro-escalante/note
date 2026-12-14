import type { DesktopUpdate, UpdateRelease } from '../shared/contract.js';

// Only the fields that are set, so states compare equal in tests.
const release = ({ version, notes }: UpdateRelease): UpdateRelease =>
  notes === undefined ? { version } : { version, notes };

/**
 * The Mac app's update state: idle → available (found, not downloaded) →
 * downloading → ready → restarting. A failed download goes back to
 * available with its error; a cancelled restart goes back to ready.
 */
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
    available: (found: UpdateRelease, installed?: string) => {
      if (state.status === 'idle' || state.status === 'available')
        set({
          status: 'available',
          ...release(found),
          ...(installed ? { installed } : {}),
        });
    },
    downloading: (found: UpdateRelease) => {
      if (state.status === 'idle' || state.status === 'available')
        set({
          status: 'downloading',
          ...release(found),
          received: 0,
          total: 0,
        });
    },
    progress: (received: number, total: number) => {
      if (state.status === 'downloading') set({ ...state, received, total });
    },
    downloaded: (version: string) => {
      if (
        state.status === 'idle' ||
        state.status === 'available' ||
        state.status === 'downloading'
      ) {
        const notes = state.status === 'idle' ? undefined : state.notes;
        set({ status: 'ready', ...release({ version, notes }) });
      }
    },
    /** The download failed: offer it again, with what went wrong. */
    dropped: (error: string) => {
      if (state.status === 'downloading')
        set({ status: 'available', ...release(state), error });
    },
    restart: () => {
      if (state.status !== 'ready')
        throw new Error('No desktop update is ready.');
      const ready = release(state);
      set({ status: 'restarting', ...ready });
      try {
        install();
      } catch (error) {
        set({ status: 'failed', ...ready });
        throw error;
      }
    },
    failed: () => {
      if (state.status === 'restarting')
        set({ status: 'failed', ...release(state) });
    },
    cancelled: () => {
      if (state.status === 'restarting')
        set({ status: 'ready', ...release(state) });
    },
  };
};
