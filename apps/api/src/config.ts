import { loadEnvFile } from 'node:process';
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
  ATTACHMENTS_DIR: z.string().min(1).default('/data/attachments'),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(524288000),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.string().optional(),
});

export function loadConfig() {
  if (process.env.NODE_ENV !== 'production') {
    try {
      loadEnvFile(fileURLToPath(new URL('../../../.env', import.meta.url)));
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
  return result.data;
}
