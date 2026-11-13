# Build context: repo kökü (Coolify'da Base Directory "/" ve Dockerfile yolu apps/worker/Dockerfile)
FROM node:24-alpine AS base
RUN npm install -g pnpm@11.13.0
WORKDIR /app

FROM base AS build
# Önce sadece kilit dosyası: bağımlılıklar değişmedikçe bu katman önbellekten gelir
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm fetch
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --offline
RUN pnpm --filter @ai-panel/worker build
# Sadece worker'ın üretim bağımlılıkları (workspace paketleri zaten pakete gömülü)
RUN pnpm --filter @ai-panel/worker deploy --prod --legacy /out

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production \
    MIGRATIONS_DIR=/app/migrations
RUN addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /out/node_modules ./node_modules
COPY --from=build --chown=app:app /out/package.json ./package.json
COPY --from=build --chown=app:app /app/apps/worker/dist ./dist
COPY --from=build --chown=app:app /app/packages/db/migrations ./migrations
USER app
# Önce bekleyen migration'lar, sonra worker
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/index.js"]
