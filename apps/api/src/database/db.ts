import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { fileURLToPath } from 'node:url';
import * as schema from './schema.js';

export const connect = (url: string) => {
  const client = postgres(url, { max: 10, connect_timeout: 5 });
  return { db: drizzle(client, { schema }), close: () => client.end() };
};

export type Db = ReturnType<typeof connect>['db'];
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export const migrateDatabase = async (url: string) => {
  // Migrations re-run CREATE ... IF NOT EXISTS, whose NOTICEs are noise.
  const client = postgres(url, {
    max: 1,
    connect_timeout: 5,
    onnotice: () => {},
  });
  try {
    // A dedicated connection holds the lock across the migrator's transactions.
    await client`select pg_advisory_lock(230412, 1)`;
    await migrate(drizzle(client), {
      migrationsFolder: fileURLToPath(
        new URL('../../drizzle/', import.meta.url),
      ),
    });
  } finally {
    await client.end();
  }
};

export const write = <T>(db: Db, run: (tx: Tx) => Promise<T>) => {
  return db.transaction(async (tx) => {
    // Lock before reading mutable state or allocating a cursor; commits cannot overtake one another.
    await tx.execute(sql`select pg_advisory_xact_lock(230412, 2)`);
    return run(tx);
  });
};
