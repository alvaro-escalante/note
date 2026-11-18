import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { and, eq, gt } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { login } from '@notex/shared';
import { write, type Db } from './db.js';
import { HttpError, parse } from './http.js';
import { sessions, users } from './schema.js';

const sessionAge = 30 * 24 * 60 * 60;
const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const identity = { id: users.id, email: users.email };

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

export async function bootstrapAdmin(
  db: Db,
  email?: string,
  password?: string,
) {
  await write(db, async (tx) => {
    if ((await tx.select({ id: users.id }).from(users).limit(1)).length > 0)
      return;
    if (!email || !password)
      throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD for first boot');
    await tx.insert(users).values({
      email: email.toLowerCase(),
      passwordHash: await argon2.hash(password),
    });
  });
}

export async function authRoutes(
  app: FastifyInstance,
  db: Db,
  secure: boolean,
) {
  const cookieName = secure ? '__Host-notex' : 'notex-local';
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: 'strict' as const,
    path: '/',
  };
  const dummyHash = await argon2.hash(randomBytes(32));
  const requestToken = (request: FastifyRequest) => {
    const cookie = request.cookies[cookieName];
    if (cookie) {
      const { valid, value } = request.unsignCookie(cookie);
      if (valid && value) return hashToken(value);
    }
  };
  const authenticate = async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('cache-control', 'no-store');
    const token = requestToken(request);
    if (token) {
      const [session] = await db
        .select({ userId: sessions.userId })
        .from(sessions)
        .where(
          and(
            eq(sessions.tokenHash, token),
            gt(sessions.expiresAt, new Date()),
          ),
        );
      if (session) {
        request.userId = session.userId;
        return;
      }
    }
    throw new HttpError(401, 'Authentication required');
  };

  app.post(
    '/auth/login',
    {
      config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const input = parse(login, request.body);
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.email, input.email));
      const matches = await argon2.verify(
        user?.passwordHash ?? dummyHash,
        input.password,
      );
      if (!user || !matches)
        throw new HttpError(401, 'Invalid email or password');
      const token = randomBytes(32).toString('base64url');
      await db.transaction(async (tx) => {
        const previous = requestToken(request);
        if (previous)
          await tx.delete(sessions).where(eq(sessions.tokenHash, previous));
        await tx.insert(sessions).values({
          tokenHash: hashToken(token),
          userId: user.id,
          expiresAt: new Date(Date.now() + sessionAge * 1000),
        });
      });
      return reply
        .header('cache-control', 'no-store')
        .setCookie(cookieName, token, {
          ...cookieOptions,
          signed: true,
          maxAge: sessionAge,
        })
        .send({ id: user.id, email: user.email });
    },
  );
  app.post(
    '/auth/logout',
    { preHandler: authenticate },
    async (request, reply) => {
      const token = requestToken(request);
      if (token) await db.delete(sessions).where(eq(sessions.tokenHash, token));
      return reply.clearCookie(cookieName, cookieOptions).code(204).send();
    },
  );
  app.get('/me', { preHandler: authenticate }, async (request) => {
    const [user] = await db
      .select(identity)
      .from(users)
      .where(eq(users.id, request.userId));
    if (!user) throw new HttpError(401, 'Authentication required');
    return user;
  });
  return authenticate;
}
