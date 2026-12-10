FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable

FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY apps/mobile/package.json apps/mobile/
RUN pnpm --filter @note/api... --filter @note/web... --filter @note/mobile install --frozen-lockfile
COPY packages/shared packages/shared
COPY apps/mobile/src apps/mobile/src
COPY apps/desktop/src/shared/contract.ts apps/desktop/src/shared/contract.ts
COPY apps/desktop/src/shared/branding.json apps/desktop/src/shared/branding.json
COPY apps/api apps/api
COPY apps/web apps/web
RUN pnpm --filter @note/api... --filter @note/web... build
RUN node apps/api/scripts/precompress.mjs apps/web/dist

FROM base AS production-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/shared/package.json packages/shared/
RUN pnpm --filter @note/api... install --frozen-lockfile --prod

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=3000 ATTACHMENTS_DIR=/data/attachments MAX_UPLOAD_BYTES=524288000 WEB_DIST_DIR=/app/apps/web/dist
RUN install -d -o node -g node /data/attachments
COPY --from=production-deps /app /app
COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/apps/api/dist apps/api/dist
COPY --from=build /app/apps/api/drizzle apps/api/drizzle
COPY --from=build /app/apps/web/dist apps/web/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=6s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health',{signal:AbortSignal.timeout(5000)}).then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "apps/api/dist/index.js"]
