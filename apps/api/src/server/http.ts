import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export const parse = <T extends z.ZodType>(
  schema: T,
  value: unknown,
): z.output<T> => {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new HttpError(
      400,
      result.error.issues
        .map(
          (issue) => `${issue.path.join('.') || 'request'}: ${issue.message}`,
        )
        .join('; '),
    );
  }
  return result.data;
};

export const first = <T>(rows: T[], resource: string): T => {
  const row = rows[0];
  if (!row) throw new HttpError(404, `${resource} not found`);
  return row;
};

export const synced = <T extends { serverSeq: bigint }>(row: T) => {
  return { ...row, serverSeq: row.serverSeq.toString() };
};

export const setErrorHandler = (app: FastifyInstance) => {
  app.setErrorHandler((error: Error, request, reply) => {
    const cause = error.cause;
    if (
      cause &&
      typeof cause === 'object' &&
      'code' in cause &&
      cause.code === '23505'
    ) {
      return reply.code(409).send({ message: 'ID already exists' });
    }
    if (
      'statusCode' in error &&
      typeof error.statusCode === 'number' &&
      error.statusCode >= 400 &&
      error.statusCode < 500
    ) {
      if (error.statusCode === 429) reply.header('retry-after', '60');
      return reply.code(error.statusCode).send({ message: error.message });
    }
    request.log.error(
      { err: { type: error.name, stack: error.stack?.split('\n').slice(1) } },
      'Request failed',
    );
    return reply.code(500).send({ message: 'Internal server error' });
  });
};
