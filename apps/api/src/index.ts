import { setTimeout as sleep } from 'node:timers/promises';
import { buildApp } from './server/app.js';
import { bootstrapAdmin } from './auth/auth.js';
import { loadConfig } from './server/config.js';
import { connect, migrateDatabase } from './database/db.js';
import { maintain } from './database/maintenance.js';

const main = async () => {
  const env = loadConfig();
  for (let attempt = 0; ; attempt++) {
    try {
      await migrateDatabase(env.DATABASE_URL);
      break;
    } catch (error) {
      const code =
        error instanceof Error && 'code' in error ? error.code : undefined;
      if (
        attempt === 14 ||
        !['ECONNREFUSED', 'CONNECT_TIMEOUT', '57P03'].includes(String(code))
      )
        throw error;
      await sleep(1000);
    }
  }
  const { db, close } = connect(env.DATABASE_URL);
  try {
    await bootstrapAdmin(db, env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
    const app = await buildApp(db, {
      secret: env.SESSION_SECRET,
      secure: env.NODE_ENV === 'production',
      logger: true,
      webDistDir: env.WEB_DIST_DIR,
      attachments: {
        directory: env.ATTACHMENTS_DIR,
        maxUploadBytes: env.MAX_UPLOAD_BYTES,
      },
    });
    const runMaintenance = () =>
      maintain(db, new Date(), env.ATTACHMENTS_DIR).catch((error: unknown) => {
        app.log.error(
          { type: error instanceof Error ? error.name : typeof error },
          'Maintenance failed',
        );
      });
    let maintenance: Promise<unknown> = Promise.resolve();
    const timer = setInterval(
      () => {
        maintenance = maintenance.then(runMaintenance);
      },
      60 * 60 * 1000,
    ).unref();
    app.addHook('onClose', async () => {
      clearInterval(timer);
      await maintenance;
      await close();
    });
    try {
      await app.listen({
        port: env.PORT,
        host: env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1',
      });
    } catch (error) {
      clearInterval(timer);
      throw error;
    }
    maintenance = runMaintenance();
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        void app.close().catch((error: unknown) => {
          app.log.error(
            { type: error instanceof Error ? error.name : typeof error },
            'Graceful shutdown failed',
          );
          process.exitCode = 1;
        });
      });
    }
  } catch (error) {
    await close();
    throw error;
  }
};

main().catch((error: unknown) => {
  if (
    error instanceof Error &&
    /^(Invalid environment configuration|Set ADMIN_EMAIL|WEB_DIST_DIR)/.test(
      error.message,
    )
  ) {
    console.error(error.message);
  } else {
    console.error(
      'API startup failed:',
      error instanceof Error && 'code' in error
        ? error.code
        : 'check database, migrations, and port',
    );
  }
  process.exitCode = 1;
});
