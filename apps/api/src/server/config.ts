import { loadEnvFile } from 'node:process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const config = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  SESSION_SECRET: z.string().min(32),
  ADMIN_EMAIL: z.preprocess(
    (v) => v || undefined,
    z.email().max(254).optional(),
  ),
  ADMIN_PASSWORD: z.preprocess(
    (v) => v || undefined,
    z.string().min(12).max(1024).optional(),
  ),
  ATTACHMENTS_DIR: z.string().min(1).optional(),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(524288000),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  WEB_DIST_DIR: z.string().trim().optional(),
  NODE_ENV: z.string().optional(),
});

export const loadConfig = () => {
  if (process.env.NODE_ENV !== 'production') {
    try {
      loadEnvFile(fileURLToPath(new URL('../../../../.env', import.meta.url)));
    } catch (error) {
      if (!(
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      ))
        throw error;
    }
  }
  const result = config.safeParse(process.env);
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration: ${result.error.issues.map(({ path }) => path.join('.')).join(', ')}`,
    );
  }
  const { ATTACHMENTS_DIR, WEB_DIST_DIR, ...env } = result.data;
  const root = fileURLToPath(new URL('../../../../', import.meta.url));
  return {
    ...env,
    ATTACHMENTS_DIR: resolve(
      root,
      ATTACHMENTS_DIR ??
        (env.NODE_ENV === 'production'
          ? '/data/attachments'
          : '.note-attachments'),
    ),
    WEB_DIST_DIR: WEB_DIST_DIR ? resolve(root, WEB_DIST_DIR) : undefined,
  };
};
