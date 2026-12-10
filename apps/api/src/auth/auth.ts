import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { and, desc, eq, gt } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { idParams, login } from '@note/shared';
import { write, type Db } from '../database/db.js';
import { first, HttpError, parse } from '../server/http.js';
import { authTokens, sessions, users } from '../database/schema.js';

const sessionAge = 30 * 24 * 60 * 60;
const bearerAgeMs = 365 * 24 * 60 * 60 * 1000;
const hashToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const identity = { id: users.id, email: users.email };
const tokenMetadata = {
  id: authTokens.id,
  createdAt: authTokens.createdAt,
  expiresAt: authTokens.expiresAt,
};

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

export const bootstrapAdmin = async (
  db: Db,
  email?: string,
  password?: string,
) => {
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
};

export const authRoutes = async (
  app: FastifyInstance,
  db: Db,
  secure: boolean,
) => {
  const cookieName = secure ? '__Host-notex' : 'notex-local';
  const cookieOptions = {
    httpOnly: true,
    secure,
    sameSite: 'strict' as const,
    path: '/',
  };
  const dummyHash = await argon2.hash(randomBytes(32));
  const sessionHash = (request: FastifyRequest) => {
    const cookie = request.cookies[cookieName];
    if (cookie) {
      const { valid, value } = request.unsignCookie(cookie);
      if (valid && value) return hashToken(value);
    }
  };
  const bearerHash = (header: string) => {
    const token = /^Bearer +([A-Za-z0-9_-]{43})$/i.exec(header)?.[1];
    return token ? hashToken(token) : undefined;
  };
  const authenticate = async (request: FastifyRequest, reply: FastifyReply) => {
    reply.header('cache-control', 'no-store');
    const bearer = request.headers.authorization;
    const hash = bearer === undefined ? undefined : bearerHash(bearer);
    if (hash) {
      const [credential] = await db
        .select({ userId: authTokens.userId })
        .from(authTokens)
        .where(
          and(
            eq(authTokens.tokenHash, hash),
            gt(authTokens.expiresAt, new Date()),
          ),
        );
      if (credential) {
        request.userId = credential.userId;
        return;
      }
    } else if (bearer === undefined) {
      const token = sessionHash(request);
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
    }
    reply.header('www-authenticate', 'Bearer');
    throw new HttpError(401, 'Authentication required');
  };
  const verifyCredentials = async (request: FastifyRequest) => {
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
    return user;
  };
  const credentialLimit = app.rateLimit({ max: 5, timeWindow: '1 minute' });

  app.post(
    '/auth/token',
    { onRequest: credentialLimit },
    async (request, reply) => {
      reply.header('cache-control', 'no-store');
      const user = await verifyCredentials(request);
      const token = randomBytes(32).toString('base64url');
      const metadata = first(
        await db
          .insert(authTokens)
          .values({
            tokenHash: hashToken(token),
            userId: user.id,
            expiresAt: new Date(Date.now() + bearerAgeMs),
          })
          .returning(tokenMetadata),
        'Token',
      );
      return reply.code(201).send({ ...metadata, token });
    },
  );
  app.get('/auth/tokens', { preHandler: authenticate }, async (request) =>
    db
      .select(tokenMetadata)
      .from(authTokens)
      .where(
        and(
          eq(authTokens.userId, request.userId),
          gt(authTokens.expiresAt, new Date()),
        ),
      )
      .orderBy(desc(authTokens.createdAt), authTokens.id),
  );
  app.delete(
    '/auth/tokens/:id',
    { preHandler: authenticate },
    async (request, reply) => {
      const { id } = parse(idParams, request.params);
      first(
        await db
          .delete(authTokens)
          .where(
            and(eq(authTokens.id, id), eq(authTokens.userId, request.userId)),
          )
          .returning({ id: authTokens.id }),
        'Token',
      );
      return reply.code(204).send();
    },
  );

  app.post(
    '/auth/login',
    { onRequest: credentialLimit },
    async (request, reply) => {
      const user = await verifyCredentials(request);
      const token = randomBytes(32).toString('base64url');
      await db.transaction(async (tx) => {
        const previous = sessionHash(request);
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
      const bearer = bearerHash(request.headers.authorization ?? '');
      if (bearer) {
        await db.delete(authTokens).where(eq(authTokens.tokenHash, bearer));
        return reply.code(204).send();
      }
      const token = sessionHash(request);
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
};
