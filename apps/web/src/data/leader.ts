import Dexie, { type Table } from 'dexie';
import type { Lead } from './sync-engine.js';

type Lease = { name: string; owner: string; expires: number };
type LeaseDb = Dexie & { leases: Table<Lease, string> };
const openLeaseDb = () => {
  const db = new Dexie('notex-sync-leases') as LeaseDb;
  db.version(1).stores({ leases: 'name' });
  return db;
};
const duration = 45000;

export const createLeader = (name: string, locks = navigator.locks): Lead => {
  if (locks)
    return async (work, signal) =>
      locks.request(name, { ifAvailable: true }, async (lock) => {
        if (!lock || signal.aborted) return false;
        await work(signal);
        return true;
      });

  const owner = crypto.randomUUID();
  const db = openLeaseDb();
  return async (work, signal) => {
    if (signal.aborted) return false;
    const acquired = await db.transaction('rw', db.leases, async () => {
      const current = await db.leases.get(name);
      if (current && current.expires > Date.now()) return false;
      await db.leases.put({ name, owner, expires: Date.now() + duration });
      return true;
    });
    if (!acquired) return false;
    const lease = new AbortController();
    let heartbeat = Promise.resolve();
    const renew = setInterval(() => {
      heartbeat = heartbeat
        .then(async () => {
          if (lease.signal.aborted) return;
          await db.transaction('rw', db.leases, async () => {
            const current = await db.leases.get(name);
            if (current?.owner !== owner || current.expires <= Date.now()) {
              lease.abort(new Error('Sync leadership expired.'));
              return;
            }
            await db.leases.put({ ...current, expires: Date.now() + duration });
          });
        })
        .catch((error: unknown) => lease.abort(error));
    }, 8000);
    try {
      await work(AbortSignal.any([signal, lease.signal]));
      return true;
    } finally {
      clearInterval(renew);
      await heartbeat;
      await db.transaction('rw', db.leases, async () => {
        if ((await db.leases.get(name))?.owner === owner)
          await db.leases.delete(name);
      });
    }
  };
};
