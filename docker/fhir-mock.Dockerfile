# MOCK FHIR server (demo/staging only). Not a real integration.
FROM node:26-alpine
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY package.json package-lock.json ./
COPY apps/worker/package.json apps/worker/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages packages
RUN npm ci --omit=dev --workspace apps/worker --include-workspace-root=false && npm i -g tsx@4
COPY apps/worker/mock apps/worker/mock
USER app
ENV FHIR_MOCK_PORT=4010
EXPOSE 4010
CMD ["tsx", "apps/worker/mock/server.ts"]
HEALTHCHECK --interval=15s --timeout=3s CMD wget -qO- http://127.0.0.1:4010/fhir/metadata >/dev/null || exit 1
