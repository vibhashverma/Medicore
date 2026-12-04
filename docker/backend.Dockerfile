# One image for the Express API, the background worker and the one-shot migration job (different commands in compose).
FROM node:26-alpine AS build
WORKDIR /app
RUN apk add --no-cache python3 make g++       # build tools for the argon2 native module
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/shared-config/package.json packages/shared-config/
COPY packages/shared-validation/package.json packages/shared-validation/
RUN npm ci --ignore-scripts=false
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/api apps/api
COPY apps/worker apps/worker
RUN npm run build -w apps/api && npm run build -w apps/worker
# production dependencies only
RUN npm ci --omit=dev --workspace apps/api --workspace apps/worker --include-workspace-root=false

FROM node:26-alpine
ENV NODE_ENV=production MIGRATIONS_DIR=/app/database/migrations
WORKDIR /app
RUN apk add --no-cache tini && addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/apps/api/dist ./api/dist
COPY --from=build --chown=app:app /app/apps/worker/dist ./worker/dist
COPY --chown=app:app database/migrations ./database/migrations
COPY --chown=app:app docker/render-start.sh ./render-start.sh
USER app
EXPOSE 4000
# tini forwards SIGTERM so the API/worker can shut down gracefully
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "api/dist/server.js"]
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:${API_PORT:-4000}/health || exit 1
